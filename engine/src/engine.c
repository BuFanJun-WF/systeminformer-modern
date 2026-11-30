/*
 * Engine lifecycle, library information and error messages.
 */

#include <stdio.h>
#include <wchar.h>
#include "sie_internal.h"

SRWLOCK SieLock = SRWLOCK_INIT;
BOOLEAN SieElevated;
LARGE_INTEGER SieQpcFrequency;

static BOOLEAN SieInitialized;
static NTSTATUS SieInitializationStatus = STATUS_UNSUCCESSFUL;
static RTL_OSVERSIONINFOEXW SieOsVersion;
static WCHAR SieCpuName[128];

// SeDebugPrivilege lets an elevated engine open system processes; harmless when not elevated.
static VOID SieEnableDebugPrivilege(VOID)
{
    HANDLE tokenHandle;
    TOKEN_PRIVILEGES privileges;

    if (!OpenProcessToken(NtCurrentProcess(), TOKEN_ADJUST_PRIVILEGES | TOKEN_QUERY, &tokenHandle))
        return;

    privileges.PrivilegeCount = 1;
    privileges.Privileges[0].Attributes = SE_PRIVILEGE_ENABLED;

    if (LookupPrivilegeValueW(NULL, SE_DEBUG_NAME, &privileges.Privileges[0].Luid))
        AdjustTokenPrivileges(tokenHandle, FALSE, &privileges, 0, NULL, NULL);

    NtClose(tokenHandle);
}

static BOOLEAN SieCheckElevation(VOID)
{
    HANDLE tokenHandle;
    TOKEN_ELEVATION elevation;
    ULONG returnLength;
    BOOLEAN elevated = FALSE;

    if (OpenProcessToken(NtCurrentProcess(), TOKEN_QUERY, &tokenHandle))
    {
        if (GetTokenInformation(tokenHandle, TokenElevation, &elevation, sizeof(elevation), &returnLength))
            elevated = elevation.TokenIsElevated != 0;

        NtClose(tokenHandle);
    }

    return elevated;
}

static VOID SieReadCpuName(VOID)
{
    DWORD size = sizeof(SieCpuName);

    if (RegGetValueW(
        HKEY_LOCAL_MACHINE,
        L"HARDWARE\\DESCRIPTION\\System\\CentralProcessor\\0",
        L"ProcessorNameString",
        RRF_RT_REG_SZ,
        NULL,
        SieCpuName,
        &size
        ) != ERROR_SUCCESS)
    {
        SieCpuName[0] = UNICODE_NULL;
    }
    else
    {
        // Registry values are padded with spaces on some systems.
        while (*SieCpuName && SieCpuName[wcslen(SieCpuName) - 1] == L' ')
            SieCpuName[wcslen(SieCpuName) - 1] = UNICODE_NULL;
    }
}

BOOLEAN SieEnsureInitialized(VOID)
{
    if (SieInitialized)
        return NT_SUCCESS(SieInitializationStatus);

    SieInitialized = TRUE;
    QueryPerformanceFrequency(&SieQpcFrequency);

    // Must run once per process before any other phlib function.
    SieInitializationStatus = PhInitializePhLib(L"si_engine");

    if (!NT_SUCCESS(SieInitializationStatus))
        return FALSE;

    SieEnableDebugPrivilege();
    SieElevated = SieCheckElevation();
    memset(&SieOsVersion, 0, sizeof(SieOsVersion));
    SieOsVersion.dwOSVersionInfoSize = sizeof(SieOsVersion);
    RtlGetVersion(&SieOsVersion);
    SieReadCpuName();

    return TRUE;
}

NTSTATUS SieGetInitializationStatus(VOID)
{
    return SieInitializationStatus;
}

ULONG SieNtToWin32(NTSTATUS Status)
{
    return RtlNtStatusToDosError(Status);
}

LARGE_INTEGER SieQueryPerformanceCounter(VOID)
{
    LARGE_INTEGER counter;
    QueryPerformanceCounter(&counter);
    return counter;
}

double SieQpcToSeconds(LARGE_INTEGER Difference)
{
    if (SieQpcFrequency.QuadPart == 0)
        return 0.0;

    return (double)Difference.QuadPart / (double)SieQpcFrequency.QuadPart;
}

ULONGLONG SieCurrentUnixMs(VOID)
{
    FILETIME fileTime;
    LARGE_INTEGER value;

    GetSystemTimeAsFileTime(&fileTime);
    value.LowPart = fileTime.dwLowDateTime;
    value.HighPart = (LONG)fileTime.dwHighDateTime;

    return SieFileTimeToUnixMs(value);
}

ULONGLONG SieFileTimeToUnixMs(LARGE_INTEGER FileTime)
{
    // 100ns intervals between 1601-01-01 and 1970-01-01.
    const ULONGLONG unixEpoch = 116444736000000000ULL;

    if (FileTime.QuadPart <= (LONGLONG)unixEpoch)
        return 0;

    return ((ULONGLONG)FileTime.QuadPart - unixEpoch) / 10000;
}

PWSTR SieDuplicateString(const wchar_t *Text, size_t Length)
{
    PWSTR copy;

    if (!Text)
        return NULL;

    if (Length == (size_t)-1)
        Length = wcslen(Text);

    copy = (PWSTR)HeapAlloc(GetProcessHeap(), 0, (Length + 1) * sizeof(wchar_t));

    if (!copy)
        return NULL;

    if (Length)
        memcpy(copy, Text, Length * sizeof(wchar_t));

    copy[Length] = UNICODE_NULL;

    return copy;
}

PWSTR SieDuplicatePhString(PPH_STRING String)
{
    if (!String)
        return NULL;

    return SieDuplicateString(String->Buffer, String->Length / sizeof(WCHAR));
}

VOID SieFreeString(PWSTR Text)
{
    if (Text)
        HeapFree(GetProcessHeap(), 0, Text);
}

PVOID SieResizeMemory(PVOID Memory, SIZE_T Size)
{
    if (Memory)
        return HeapReAlloc(GetProcessHeap(), HEAP_ZERO_MEMORY, Memory, Size);

    return HeapAlloc(GetProcessHeap(), HEAP_ZERO_MEMORY, Size);
}

ULONG SieSystemMessage(ULONG Code, PWSTR Buffer, ULONG BufferCch)
{
    ULONG length;

    length = FormatMessageW(
        FORMAT_MESSAGE_FROM_SYSTEM | FORMAT_MESSAGE_IGNORE_INSERTS,
        NULL,
        Code,
        MAKELANGID(LANG_NEUTRAL, SUBLANG_DEFAULT),
        Buffer,
        BufferCch,
        NULL
        );

    if (length == 0)
        length = (ULONG)swprintf_s(Buffer, BufferCch, L"Unknown error (0x%08X)", Code);

    while (length > 0 && (Buffer[length - 1] == L'\r' || Buffer[length - 1] == L'\n' || Buffer[length - 1] == L' '))
        Buffer[--length] = UNICODE_NULL;

    return length;
}

VOID SieJsonPhString(PSIE_JSON Json, const char *Key, PPH_STRING String)
{
    if (String)
        SieJsonString(Json, Key, String->Buffer, String->Length / sizeof(WCHAR));
    else
        SieJsonNull(Json, Key);
}

char *SieErrorDocument(ULONG Code)
{
    SIE_JSON json;
    WCHAR message[512];

    SieJsonInit(&json);
    SieSystemMessage(Code, message, RTL_NUMBER_OF(message));
    SieJsonObjectBegin(&json, NULL);
    SieJsonObjectBegin(&json, "error");
    SieJsonUint(&json, "code", Code);
    SieJsonString(&json, "message", message, (size_t)-1);
    SieJsonEnd(&json);
    SieJsonEnd(&json);

    return SieJsonDetach(&json);
}

VOID sie_free(void *Memory)
{
    if (Memory)
        HeapFree(GetProcessHeap(), 0, Memory);
}

uint32_t sie_abi_version(void)
{
    return SIE_ABI_VERSION;
}

char *sie_library_info(void)
{
    SIE_JSON json;
    WCHAR computerName[MAX_COMPUTERNAME_LENGTH + 1] = { 0 };
    WCHAR userName[256] = { 0 };
    DWORD size;
    PCWSTR product;

    SIE_ENTER();
    SieJsonInit(&json);

    if (!SieEnsureInitialized())
    {
        SIE_LEAVE();
        return SieErrorDocument(SieNtToWin32(SieInitializationStatus));
    }

    if (SieOsVersion.dwBuildNumber >= 22000)
        product = L"Windows 11";
    else if (SieOsVersion.dwBuildNumber >= 10240)
        product = L"Windows 10";
    else
        product = L"Windows";

    size = RTL_NUMBER_OF(computerName);
    GetComputerNameExW(ComputerNameDnsHostname, computerName, &size);
    size = RTL_NUMBER_OF(userName);
    GetUserNameW(userName, &size);

    SieJsonObjectBegin(&json, NULL);
    SieJsonUint(&json, "abiVersion", SIE_ABI_VERSION);
    SieJsonLatin1(&json, "version", SI_ENGINE_VERSION);
    SieJsonBool(&json, "elevated", SieElevated ? 1 : 0);
    SieJsonObjectBegin(&json, "os");
    SieJsonUint(&json, "major", SieOsVersion.dwMajorVersion);
    SieJsonUint(&json, "minor", SieOsVersion.dwMinorVersion);
    SieJsonUint(&json, "build", SieOsVersion.dwBuildNumber);
    SieJsonString(&json, "product", product, (size_t)-1);
    SieJsonEnd(&json);
    SieJsonString(&json, "computer", computerName[0] ? computerName : NULL, (size_t)-1);
    SieJsonString(&json, "user", userName[0] ? userName : NULL, (size_t)-1);
    SieJsonObjectBegin(&json, "cpu");
    SieJsonString(&json, "name", SieCpuName[0] ? SieCpuName : NULL, (size_t)-1);
#if defined(_M_ARM64)
    SieJsonLatin1(&json, "architecture", "arm64");
#else
    SieJsonLatin1(&json, "architecture", "x64");
#endif
    SieJsonUint(&json, "logicalProcessors", PhSystemProcessorInformation.NumberOfProcessors);
    SieJsonEnd(&json);
    SieJsonUint(&json, "pageSize", PhSystemBasicInformation.PageSize);
    SieJsonUint(&json, "physicalMemoryBytes", (uint64_t)PhSystemBasicInformation.NumberOfPhysicalPages * PhSystemBasicInformation.PageSize);
    SieJsonEnd(&json);

    SIE_LEAVE();
    return SieJsonDetach(&json);
}

char *sie_status_message(int32_t Code)
{
    SIE_JSON json;
    WCHAR message[512];

    SieJsonInit(&json);
    SieSystemMessage((ULONG)Code, message, RTL_NUMBER_OF(message));
    SieJsonObjectBegin(&json, NULL);
    SieJsonUint(&json, "code", (uint64_t)(ULONG)Code);
    SieJsonString(&json, "message", message, (size_t)-1);
    SieJsonEnd(&json);

    return SieJsonDetach(&json);
}

BOOL WINAPI DllMain(HINSTANCE Instance, DWORD Reason, LPVOID Reserved)
{
    // Initialization is lazy (see SieEnsureInitialized): phlib creates
    // synchronization objects that must not be touched under the loader lock.
    UNREFERENCED_PARAMETER(Instance);
    UNREFERENCED_PARAMETER(Reason);
    UNREFERENCED_PARAMETER(Reserved);
    return TRUE;
}
