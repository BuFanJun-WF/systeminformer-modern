/*
 * Network endpoints through iphlpapi (the same tables netstat uses):
 * GetExtendedTcpTable / GetExtendedUdpTable carry the owning PID directly.
 */

#include <stdio.h>
// phlib headers first (see sie_internal.h), then the Winsock and iphlpapi
// headers whose tables this file reads.
#include "sie_internal.h"
#include <winsock2.h>
#include <ws2tcpip.h>
#include <iphlpapi.h>

// Ports in the MIB tables are in network byte order in the low 16 bits.
static USHORT SiePortToNetwork(uint16_t Port)
{
    return _byteswap_ushort((USHORT)Port);
}

static VOID SieWriteIpv4(SIE_JSON *Json, const char *Key, const UCHAR *Address)
{
    WCHAR text[INET_ADDRSTRLEN];

    swprintf_s(text, RTL_NUMBER_OF(text), L"%u.%u.%u.%u", Address[0], Address[1], Address[2], Address[3]);
    SieJsonString(Json, Key, text, (size_t)-1);
}

static VOID SieWriteIpv6(SIE_JSON *Json, const char *Key, const UCHAR *Address)
{
    WCHAR text[INET6_ADDRSTRLEN];
    ULONG length = RTL_NUMBER_OF(text);

    if (IN6_IS_ADDR_V4MAPPED((const IN6_ADDR *)Address))
    {
        // IPv4-mapped endpoints read better as plain IPv4.
        SieWriteIpv4(Json, Key, Address + 12);
        return;
    }

    if (RtlIpv6AddressToStringExW((PIN6_ADDR)Address, 0, 0, text, &length) == STATUS_SUCCESS)
        SieJsonString(Json, Key, text, (size_t)-1);
    else
        SieJsonNull(Json, Key);
}

static VOID SieWriteConnection(
    SIE_JSON *Json,
    const char *Protocol,
    const UCHAR *LocalAddress,
    USHORT LocalPort,
    const UCHAR *RemoteAddress,
    USHORT RemotePort,
    ULONG State,
    ULONG ProcessId,
    BOOLEAN Ipv6
    )
{
    SieJsonObjectBegin(Json, NULL);
    SieJsonLatin1(Json, "protocol", Protocol);
    SieJsonUint(Json, "family", Ipv6 ? 6 : 4);

    if (Ipv6)
        SieWriteIpv6(Json, "localAddress", LocalAddress);
    else
        SieWriteIpv4(Json, "localAddress", LocalAddress);

    SieJsonUint(Json, "localPort", SiePortToNetwork(LocalPort));

    if (RemoteAddress)
    {
        if (Ipv6)
            SieWriteIpv6(Json, "remoteAddress", RemoteAddress);
        else
            SieWriteIpv4(Json, "remoteAddress", RemoteAddress);

        SieJsonUint(Json, "remotePort", SiePortToNetwork(RemotePort));
    }
    else
    {
        SieJsonNull(Json, "remoteAddress");
        SieJsonUint(Json, "remotePort", 0);
    }

    SieJsonUint(Json, "state", State);
    SieJsonUint(Json, "processId", ProcessId);
    SieJsonEnd(Json);
}

// ---- tables ----------------------------------------------------------------

typedef DWORD (WINAPI *SIE_TABLE_FN)(PVOID Table, PULONG Size, BOOL Order, ULONG Family, ULONG TableClass);

static DWORD WINAPI SieGetTcpTable(PVOID Table, PULONG Size, BOOL Order, ULONG Family, ULONG TableClass)
{
    return GetExtendedTcpTable(Table, Size, Order, Family, (TCP_TABLE_CLASS)TableClass, 0);
}

static DWORD WINAPI SieGetUdpTable(PVOID Table, PULONG Size, BOOL Order, ULONG Family, ULONG TableClass)
{
    return GetExtendedUdpTable(Table, Size, Order, Family, (UDP_TABLE_CLASS)TableClass, 0);
}

// Queries one table into a process-heap buffer (free with HeapFree). The buffer
// starts at 64 KiB and grows until it fits; all four MIB tables start with dwNumEntries.
static PVOID SieGetTable(SIE_TABLE_FN GetTable, ULONG Family, ULONG TableClass, PULONG Entries)
{
    PVOID table;
    ULONG size = 0x10000;
    DWORD error;

    table = HeapAlloc(GetProcessHeap(), 0, size);

    while (table)
    {
        error = GetTable(table, &size, FALSE, Family, TableClass);

        if (error == NO_ERROR)
        {
            *Entries = *(PULONG)table;
            return table;
        }

        HeapFree(GetProcessHeap(), 0, table);

        if (error != ERROR_INSUFFICIENT_BUFFER)
            break;

        table = HeapAlloc(GetProcessHeap(), 0, size);
    }

    return NULL;
}

static char *SieNetworkFailure(NTSTATUS Status)
{
    SIE_LEAVE();
    return SieErrorDocument(SieNtToWin32(Status));
}

char *sie_network_snapshot(void)
{
    SIE_JSON json;
    PMIB_TCPTABLE_OWNER_PID tcp4 = NULL;
    PMIB_TCP6TABLE_OWNER_PID tcp6 = NULL;
    PMIB_UDPTABLE_OWNER_PID udp4 = NULL;
    PMIB_UDP6TABLE_OWNER_PID udp6 = NULL;
    ULONG count4 = 0;
    ULONG count6 = 0;
    ULONG udpCount4 = 0;
    ULONG udpCount6 = 0;
    ULONG i;

    SIE_ENTER();
    SieJsonInit(&json);

    if (!SieEnsureInitialized())
        return SieNetworkFailure(SieGetInitializationStatus());

    tcp4 = SieGetTable(SieGetTcpTable, AF_INET, TCP_TABLE_OWNER_PID_ALL, &count4);
    tcp6 = SieGetTable(SieGetTcpTable, AF_INET6, TCP_TABLE_OWNER_PID_ALL, &count6);
    udp4 = SieGetTable(SieGetUdpTable, AF_INET, UDP_TABLE_OWNER_PID, &udpCount4);
    udp6 = SieGetTable(SieGetUdpTable, AF_INET6, UDP_TABLE_OWNER_PID, &udpCount6);

    if (!tcp4 || !tcp6 || !udp4 || !udp6)
        goto Failure;

    SieJsonObjectBegin(&json, NULL);
    SieJsonUint(&json, "timestamp", SieCurrentUnixMs());
    SieJsonArrayBegin(&json, "connections");

    for (i = 0; i < count4; i++)
    {
        PMIB_TCPROW_OWNER_PID row = &tcp4->table[i];
        const UCHAR *remote = row->dwState == MIB_TCP_STATE_LISTEN ? NULL : (const UCHAR *)&row->dwRemoteAddr;
        USHORT remotePort = remote ? (USHORT)row->dwRemotePort : 0;

        SieWriteConnection(&json, "tcp", (const UCHAR *)&row->dwLocalAddr, (USHORT)row->dwLocalPort,
            remote, remotePort, row->dwState, row->dwOwningPid, FALSE);
    }

    for (i = 0; i < count6; i++)
    {
        PMIB_TCP6ROW_OWNER_PID row = &tcp6->table[i];
        const UCHAR *remote = row->dwState == MIB_TCP_STATE_LISTEN ? NULL : row->ucRemoteAddr;
        USHORT remotePort = remote ? (USHORT)row->dwRemotePort : 0;

        SieWriteConnection(&json, "tcp", row->ucLocalAddr, (USHORT)row->dwLocalPort,
            remote, remotePort, row->dwState, row->dwOwningPid, TRUE);
    }

    for (i = 0; i < udpCount4; i++)
        SieWriteConnection(&json, "udp", (const UCHAR *)&udp4->table[i].dwLocalAddr, (USHORT)udp4->table[i].dwLocalPort,
            NULL, 0, 0, udp4->table[i].dwOwningPid, FALSE);

    for (i = 0; i < udpCount6; i++)
        SieWriteConnection(&json, "udp", udp6->table[i].ucLocalAddr, (USHORT)udp6->table[i].dwLocalPort,
            NULL, 0, 0, udp6->table[i].dwOwningPid, TRUE);

    SieJsonEnd(&json);
    SieJsonEnd(&json);

    HeapFree(GetProcessHeap(), 0, tcp4);
    HeapFree(GetProcessHeap(), 0, tcp6);
    HeapFree(GetProcessHeap(), 0, udp4);
    HeapFree(GetProcessHeap(), 0, udp6);
    SIE_LEAVE();
    return SieJsonDetach(&json);

Failure:
    if (tcp4)
        HeapFree(GetProcessHeap(), 0, tcp4);
    if (tcp6)
        HeapFree(GetProcessHeap(), 0, tcp6);
    if (udp4)
        HeapFree(GetProcessHeap(), 0, udp4);
    if (udp6)
        HeapFree(GetProcessHeap(), 0, udp6);

    return SieNetworkFailure(STATUS_UNSUCCESSFUL);
}

int32_t sie_network_close(
    const wchar_t *Protocol,
    const wchar_t *LocalAddress,
    uint16_t LocalPort,
    const wchar_t *RemoteAddress,
    uint16_t RemotePort)
{
    DWORD error;

    // The lock only has to cover initialization; SetTcpEntry touches no engine state.
    SIE_ENTER();

    if (!SieEnsureInitialized())
    {
        ULONG failure = SieNtToWin32(SieGetInitializationStatus());
        SIE_LEAVE();
        return (int32_t)failure;
    }

    SIE_LEAVE();

    // Only TCP connections can be torn down; UDP endpoints have no such call.
    if (!Protocol || wcscmp(Protocol, L"tcp") != 0 || !LocalAddress || !RemoteAddress)
        return ERROR_NOT_SUPPORTED;

    if (wcschr(LocalAddress, L':'))
    {
        MIB_TCP6ROW row;
        PCWSTR terminator;
        FARPROC setTcp6Entry = GetProcAddress(LoadLibraryW(L"iphlpapi.dll"), "SetTcp6Entry");

        memset(&row, 0, sizeof(row));

        // MIB_TCP6ROW carries IN6_ADDR members (not byte arrays) in this SDK.
        if (!setTcp6Entry || !NT_SUCCESS(RtlIpv6StringToAddressW(LocalAddress, &terminator, &row.LocalAddr)) ||
            !NT_SUCCESS(RtlIpv6StringToAddressW(RemoteAddress, &terminator, &row.RemoteAddr)))
        {
            return ERROR_INVALID_PARAMETER;
        }

        row.dwLocalPort = SiePortToNetwork(LocalPort);
        row.dwRemotePort = SiePortToNetwork(RemotePort);
        row.State = MIB_TCP_STATE_DELETE_TCB;
        error = ((DWORD (WINAPI *)(PMIB_TCP6ROW))setTcp6Entry)(&row);
    }
    else
    {
        MIB_TCPROW row;
        PCWSTR terminator;

        memset(&row, 0, sizeof(row));

        if (!NT_SUCCESS(RtlIpv4StringToAddressW(LocalAddress, TRUE, &terminator, (PIN_ADDR)&row.dwLocalAddr)) ||
            !NT_SUCCESS(RtlIpv4StringToAddressW(RemoteAddress, TRUE, &terminator, (PIN_ADDR)&row.dwRemoteAddr)))
        {
            return ERROR_INVALID_PARAMETER;
        }

        row.dwLocalPort = SiePortToNetwork(LocalPort);
        row.dwRemotePort = SiePortToNetwork(RemotePort);
        row.dwState = MIB_TCP_STATE_DELETE_TCB;
        error = SetTcpEntry(&row);
    }

    return (int32_t)error;
}
