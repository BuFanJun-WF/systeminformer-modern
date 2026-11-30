/*
 * Process record helpers: lookup, user-name cache, slow field refresh.
 */

#include <wchar.h>
#include "process_internal.h"

PSIE_PROCESS_RECORD SieRecords;
ULONG SieRecordCount;
ULONG SieRecordCapacity;

// Totals of the latest snapshot, published for sie_system_summary().
ULONG SieProcessCount;
ULONG SieThreadCount;
ULONG64 SieHandleCount;

VOID SieFreeRecordStrings(PSIE_PROCESS_RECORD Record)
{
    SieFreeString(Record->Name);
    SieFreeString(Record->Path);
    SieFreeString(Record->Sid);
    SieFreeString(Record->User);
    Record->Name = NULL;
    Record->Path = NULL;
    Record->Sid = NULL;
    Record->User = NULL;
}

ULONG64 SieDelta(ULONG64 Current, ULONG64 Previous)
{
    return Current > Previous ? Current - Previous : 0;
}

// Binary search over records sorted by Pid. A record matches only when the
// creation time matches as well: PIDs are recycled and a reused PID is a new process.
PSIE_PROCESS_RECORD SieFindRecord(PSIE_PROCESS_RECORD Records, ULONG Count, HANDLE Pid, PLARGE_INTEGER CreateTime)
{
    ULONG_PTR pid = (ULONG_PTR)Pid;
    LONG low = 0;
    LONG high = (LONG)Count - 1;

    while (low <= high)
    {
        LONG middle = low + (high - low) / 2;
        ULONG_PTR candidate = (ULONG_PTR)Records[middle].Pid;

        if (candidate < pid)
            low = middle + 1;
        else if (candidate > pid)
            high = middle - 1;
        else if (!CreateTime || Records[middle].CreateTime.QuadPart == CreateTime->QuadPart)
            return &Records[middle];
        else
            return NULL;
    }

    return NULL;
}

PSYSTEM_PROCESS_INFORMATION SieFindProcessInformation(PVOID Buffer, HANDLE Pid)
{
    PSYSTEM_PROCESS_INFORMATION process = PH_FIRST_PROCESS(Buffer);

    while (process)
    {
        if (process->UniqueProcessId == Pid)
            return process;

        process = PH_NEXT_PROCESS(process);
    }

    return NULL;
}

// The process base priority is the kernel's priority class; thread boosts never change it.
UCHAR SieClassFromBasePriority(LONG BasePriority)
{
    if (BasePriority >= 24)
        return SIE_PRIORITY_REALTIME;
    if (BasePriority >= 13)
        return SIE_PRIORITY_HIGH;
    if (BasePriority >= 10)
        return SIE_PRIORITY_ABOVE_NORMAL;
    if (BasePriority >= 8)
        return SIE_PRIORITY_NORMAL;
    if (BasePriority >= 6)
        return SIE_PRIORITY_BELOW_NORMAL;

    return SIE_PRIORITY_IDLE;
}

// ---- user name cache -------------------------------------------------------

typedef struct _SIE_USER_ENTRY
{
    PWSTR Sid;
    PWSTR User;
} SIE_USER_ENTRY;

static SIE_USER_ENTRY *SieUsers;
static ULONG SieUserCount;
static ULONG SieUserCapacity;

static PWSTR SieFormatUser(PCWSTR Domain, size_t DomainCch, PCWSTR Name, size_t NameCch)
{
    size_t length = DomainCch + 1 + NameCch;
    PWSTR result = (PWSTR)HeapAlloc(GetProcessHeap(), 0, (length + 1) * sizeof(WCHAR));

    if (!result)
        return NULL;

    if (DomainCch)
        wmemcpy(result, Domain, DomainCch);

    result[DomainCch] = L'\\';
    wmemcpy(result + DomainCch + 1, Name, NameCch);
    result[length] = UNICODE_NULL;

    return result;
}

// LSA lookups are slow; the engine remembers SID -> "DOMAIN\\user" for its lifetime.
static VOID SieCacheUser(PCWSTR Sid, PCWSTR User)
{
    PWSTR sidCopy = SieDuplicateString(Sid, (size_t)-1);
    PWSTR userCopy = SieDuplicateString(User, (size_t)-1);

    if (!sidCopy || !userCopy)
    {
        SieFreeString(sidCopy);
        SieFreeString(userCopy);
        return;
    }

    if (SieUserCount == SieUserCapacity)
    {
        ULONG capacity = SieUserCapacity ? SieUserCapacity * 2 : 16;
        SIE_USER_ENTRY *users = (SIE_USER_ENTRY *)SieResizeMemory(SieUsers, sizeof(SIE_USER_ENTRY) * capacity);

        if (!users)
        {
            SieFreeString(sidCopy);
            SieFreeString(userCopy);
            return;
        }

        SieUsers = users;
        SieUserCapacity = capacity;
    }

    SieUsers[SieUserCount].Sid = sidCopy;
    SieUsers[SieUserCount].User = userCopy;
    SieUserCount++;
}

// Returns a new string (free with SieFreeString): the account name for a SID,
// or the SID text itself when LSA cannot resolve it.
static PWSTR SieLookupUserName(PSID Sid)
{
    PPH_STRING sidString;
    PWSTR result = NULL;
    ULONG i;

    sidString = PhSidToStringSid(Sid);

    if (!sidString)
        return NULL;

    for (i = 0; i < SieUserCount; i++)
    {
        if (wcscmp(SieUsers[i].Sid, sidString->Buffer) == 0)
        {
            result = SieDuplicateString(SieUsers[i].User, (size_t)-1);
            PhDereferenceObject(sidString);
            return result;
        }
    }

    {
        PPH_STRING name = NULL;
        PPH_STRING domain = NULL;

        if (NT_SUCCESS(PhLookupSid(Sid, &name, &domain, NULL)) && name)
        {
            if (domain && domain->Length)
                result = SieFormatUser(domain->Buffer, domain->Length / sizeof(WCHAR), name->Buffer, name->Length / sizeof(WCHAR));
            else
                result = SieDuplicatePhString(name);
        }

        if (name)
            PhDereferenceObject(name);
        if (domain)
            PhDereferenceObject(domain);
    }

    if (!result)
        result = SieDuplicatePhString(sidString);

    if (result)
        SieCacheUser(sidString->Buffer, result);

    PhDereferenceObject(sidString);

    return result;
}

// ---- slow fields -----------------------------------------------------------

VOID SieRefreshSlow(PSIE_PROCESS_RECORD Record, PSYSTEM_PROCESS_INFORMATION Process, LARGE_INTEGER Now)
{
    HANDLE processHandle;
    HANDLE tokenHandle;
    PVOID tokenUser;
    PPH_STRING path;
    BOOLEAN isWow64;
    PS_PROTECTION protection;
    MANDATORY_LEVEL integrity;
    TOKEN_ELEVATION_TYPE elevationType;
    BOOLEAN appContainer;

    SieFreeRecordStrings(Record);
    Record->Integrity = SIE_UNKNOWN;
    Record->Elevated = SIE_UNKNOWN;
    Record->Wow64 = SIE_UNKNOWN;
    Record->AppContainer = FALSE;
    Record->Protected = FALSE;

    if (Process->ImageName.Length)
        Record->Name = SieDuplicateString(Process->ImageName.Buffer, Process->ImageName.Length / sizeof(WCHAR));

    if (!NT_SUCCESS(PhOpenProcess(&processHandle, PROCESS_QUERY_LIMITED_INFORMATION, Process->UniqueProcessId)))
        goto Finish;

    path = NULL;

    if (NT_SUCCESS(PhGetProcessImageFileNameWin32(processHandle, &path)) && path)
    {
        Record->Path = SieDuplicatePhString(path);
        PhDereferenceObject(path);
    }

    if (NT_SUCCESS(PhOpenProcessToken(processHandle, TOKEN_QUERY, &tokenHandle)))
    {
        tokenUser = NULL;

        if (NT_SUCCESS(PhQueryTokenVariableSize(tokenHandle, TokenUser, &tokenUser)))
        {
            PSID sid = ((PTOKEN_USER)tokenUser)->User.Sid;
            PPH_STRING sidString = PhSidToStringSid(sid);

            if (sidString)
            {
                Record->Sid = SieDuplicatePhString(sidString);
                PhDereferenceObject(sidString);
            }

            Record->User = SieLookupUserName(sid);
            PhFree(tokenUser);
        }

        if (NT_SUCCESS(PhGetTokenIntegrityLevel(tokenHandle, &integrity, NULL)))
            Record->Integrity = (UCHAR)integrity;

        if (NT_SUCCESS(PhGetTokenElevationType(tokenHandle, &elevationType)))
            Record->Elevated = elevationType == TokenElevationTypeFull ? 1 : 0;

        if (NT_SUCCESS(PhGetTokenIsAppContainer(tokenHandle, &appContainer)))
            Record->AppContainer = appContainer ? TRUE : FALSE;

        NtClose(tokenHandle);
    }

    isWow64 = FALSE;

    if (NT_SUCCESS(PhGetProcessIsWow64(processHandle, &isWow64)))
        Record->Wow64 = isWow64 ? 1 : 0;

    protection.Type = 0;

    if (NT_SUCCESS(PhGetProcessProtection(processHandle, &protection)))
        Record->Protected = protection.Type != 0;

    NtClose(processHandle);

Finish:
    Record->SlowChecked = TRUE;
    Record->SlowQpc = Now;
}

VOID SieWriteSlowFields(SIE_JSON *Json, PSIE_PROCESS_RECORD Record)
{
    SieJsonString(Json, "path", Record->Path, (size_t)-1);
    SieJsonString(Json, "user", Record->User, (size_t)-1);

    if (Record->Integrity == SIE_UNKNOWN)
        SieJsonNull(Json, "integrity");
    else
        SieJsonUint(Json, "integrity", Record->Integrity);

    SieJsonBool(Json, "elevated", Record->Elevated);
    SieJsonBool(Json, "appContainer", Record->SlowChecked ? (Record->AppContainer ? 1 : 0) : 2);
    SieJsonBool(Json, "wow64", Record->Wow64 == SIE_UNKNOWN ? 2 : (Record->Wow64 ? 1 : 0));
    SieJsonBool(Json, "protected", Record->SlowChecked ? (Record->Protected ? 1 : 0) : 2);
}
