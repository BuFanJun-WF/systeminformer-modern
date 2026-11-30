/*
 * Process bookkeeping shared by the process_*.c translation units.
 */

#ifndef SI_ENGINE_PROCESS_INTERNAL_H
#define SI_ENGINE_PROCESS_INTERNAL_H

#include "sie_internal.h"

// Slow (handle-based) fields are refreshed at most this often, per process.
#define SIE_SLOW_REFRESH_SECONDS 10.0
// Sentinel for a slow field that could not be determined.
#define SIE_UNKNOWN 0xFF

// Kernel priority class values expected by PhSetProcessPriorityClass (ntpsapi.h).
#define SIE_CLASS_IDLE PROCESS_PRIORITY_CLASS_IDLE
#define SIE_CLASS_NORMAL PROCESS_PRIORITY_CLASS_NORMAL
#define SIE_CLASS_HIGH PROCESS_PRIORITY_CLASS_HIGH
#define SIE_CLASS_REALTIME PROCESS_PRIORITY_CLASS_REALTIME
#define SIE_CLASS_BELOW_NORMAL PROCESS_PRIORITY_CLASS_BELOW_NORMAL
#define SIE_CLASS_ABOVE_NORMAL PROCESS_PRIORITY_CLASS_ABOVE_NORMAL

typedef struct _SIE_PROCESS_RECORD
{
    HANDLE Pid;
    HANDLE ParentPid;
    LARGE_INTEGER CreateTime;

    // Sample taken by the last snapshot; rates are deltas against these.
    ULONG64 CpuTime;
    ULONG64 ReadTransfer;
    ULONG64 WriteTransfer;
    LARGE_INTEGER SampleQpc;

    // Slow fields, meaningful once SlowChecked is set.
    BOOLEAN SlowChecked;
    LARGE_INTEGER SlowQpc;
    PWSTR Name;
    PWSTR Path;
    PWSTR Sid;
    PWSTR User;
    UCHAR Integrity;
    UCHAR Elevated; // 0 no, 1 yes, SIE_UNKNOWN when the token could not be read
    BOOLEAN AppContainer;
    UCHAR Wow64; // 0 native, 1 WoW64, SIE_UNKNOWN when unknown
    BOOLEAN Protected;
} SIE_PROCESS_RECORD, *PSIE_PROCESS_RECORD;

// Records of the latest snapshot, sorted by Pid.
extern PSIE_PROCESS_RECORD SieRecords;
extern ULONG SieRecordCount;
extern ULONG SieRecordCapacity;

ULONG64 SieDelta(ULONG64 Current, ULONG64 Previous);
VOID SieFreeRecordStrings(PSIE_PROCESS_RECORD Record);
PSIE_PROCESS_RECORD SieFindRecord(PSIE_PROCESS_RECORD Records, ULONG Count, HANDLE Pid, PLARGE_INTEGER CreateTime);
PSYSTEM_PROCESS_INFORMATION SieFindProcessInformation(PVOID Buffer, HANDLE Pid);
UCHAR SieClassFromBasePriority(LONG BasePriority);
VOID SieRefreshSlow(PSIE_PROCESS_RECORD Record, PSYSTEM_PROCESS_INFORMATION Process, LARGE_INTEGER Now);
// Writes path, user, integrity, elevated, appContainer, wow64 and protected.
VOID SieWriteSlowFields(SIE_JSON *Json, PSIE_PROCESS_RECORD Record);

#endif
