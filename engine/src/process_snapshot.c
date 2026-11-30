/*
 * The process snapshot: every process, with CPU and I/O rates derived from the
 * previous snapshot. See the comment at the top of process_common.c.
 */

#include <stdio.h>
#include <stdio.h>
#include "process_internal.h"

// The array not currently backing SieRecords, reused by the next snapshot.
static PSIE_PROCESS_RECORD SieSpareRecords;
static ULONG SieSpareCapacity;
// When the previous snapshot was taken; rates need a time base.
static LARGE_INTEGER SieSnapshotQpc;
static BOOLEAN SieSnapshotValid;

static int __cdecl SieCompareRecords(const void *Left, const void *Right)
{
    ULONG_PTR left = (ULONG_PTR)((PSIE_PROCESS_RECORD)Left)->Pid;
    ULONG_PTR right = (ULONG_PTR)((PSIE_PROCESS_RECORD)Right)->Pid;

    if (left < right)
        return -1;

    if (left > right)
        return 1;

    return 0;
}

static PSIE_PROCESS_RECORD SieEnsureCapacity(PSIE_PROCESS_RECORD Records, PULONG Capacity, ULONG Needed)
{
    PSIE_PROCESS_RECORD records;

    if (*Capacity >= Needed)
        return Records;

    records = (PSIE_PROCESS_RECORD)SieResizeMemory(Records, sizeof(SIE_PROCESS_RECORD) * Needed);

    if (records)
        *Capacity = Needed;

    return records;
}

// Releases the strings of every record but keeps the array.
static VOID SieClearRecords(PSIE_PROCESS_RECORD Records, ULONG Count)
{
    ULONG i;

    if (!Records)
        return;

    for (i = 0; i < Count; i++)
        SieFreeRecordStrings(&Records[i]);

    // The array itself stays allocated: it becomes the spare for the next snapshot.
}

// The idle process and the system process have no image name.
static VOID SieWriteName(SIE_JSON *Json, PSIE_PROCESS_RECORD Record, PSYSTEM_PROCESS_INFORMATION Process)
{
    WCHAR fallback[32];

    if (Record->Name)
    {
        SieJsonString(Json, "name", Record->Name, (size_t)-1);
        return;
    }

    if ((ULONG_PTR)Record->Pid == 0)
    {
        SieJsonString(Json, "name", L"System Idle Process", (size_t)-1);
        return;
    }

    if ((ULONG_PTR)Record->Pid == 4)
    {
        SieJsonString(Json, "name", L"System", (size_t)-1);
        return;
    }

    if (Process->ImageName.Length)
    {
        SieJsonString(Json, "name", Process->ImageName.Buffer, Process->ImageName.Length / sizeof(WCHAR));
        return;
    }

    swprintf_s(fallback, RTL_NUMBER_OF(fallback), L"Process %lu", (ULONG)(ULONG_PTR)Record->Pid);
    SieJsonString(Json, "name", fallback, (size_t)-1);
}

char *sie_process_snapshot(void)
{
    SIE_JSON json;
    PVOID buffer = NULL;
    PSYSTEM_PROCESS_INFORMATION process;
    PSIE_PROCESS_RECORD current = NULL;
    PSIE_PROCESS_RECORD previous;
    ULONG previousCount;
    ULONG currentCapacity;
    ULONG count = 0;
    ULONG i;
    LARGE_INTEGER now;
    LARGE_INTEGER elapsed;
    ULONG64 threadCount = 0;
    ULONG64 handleCount = 0;
    uint64_t intervalMs = 0;
    NTSTATUS status;

    // Shared state is read only inside the lock: a C initializer would run at
    // function entry, before the lock, and hand this call a stale snapshot.
    SIE_ENTER();
    SieJsonInit(&json);

    if (!SieEnsureInitialized())
        goto InitFailure;

    if (!NT_SUCCESS(status = PhEnumProcesses(&buffer)))
        goto Failure;

    previous = SieRecords;
    previousCount = SieRecordCount;
    currentCapacity = SieSpareCapacity;

    process = PH_FIRST_PROCESS(buffer);

    while (process)
    {
        count++;
        process = PH_NEXT_PROCESS(process);
    }

    current = SieEnsureCapacity(SieSpareRecords, &currentCapacity, count ? count : 1);

    if (!current)
    {
        status = STATUS_NO_MEMORY;
        goto Failure;
    }

    memset(current, 0, sizeof(SIE_PROCESS_RECORD) * (count ? count : 1));
    now = SieQueryPerformanceCounter();

    if (SieSnapshotValid)
    {
        elapsed.QuadPart = now.QuadPart - SieSnapshotQpc.QuadPart;
        intervalMs = (uint64_t)(SieQpcToSeconds(elapsed) * 1000.0);
    }

    SieSnapshotQpc = now;
    SieSnapshotValid = TRUE;

    SieJsonObjectBegin(&json, NULL);
    SieJsonUint(&json, "timestamp", SieCurrentUnixMs());
    SieJsonArrayBegin(&json, "processes");

    process = PH_FIRST_PROCESS(buffer);
    i = 0;

    while (process)
    {
        PSIE_PROCESS_RECORD record = &current[i];
        PSIE_PROCESS_RECORD old = SieFindRecord(previous, previousCount, process->UniqueProcessId, &process->CreateTime);
        double seconds = 0.0;

        if (old)
        {
            // Carry the slow fields over; ownership of the strings moves with them.
            record->Name = old->Name;
            record->Path = old->Path;
            record->Sid = old->Sid;
            record->User = old->User;
            record->Integrity = old->Integrity;
            record->Elevated = old->Elevated;
            record->AppContainer = old->AppContainer;
            record->Wow64 = old->Wow64;
            record->Protected = old->Protected;
            record->SlowChecked = old->SlowChecked;
            record->SlowQpc = old->SlowQpc;
            old->Name = NULL;
            old->Path = NULL;
            old->Sid = NULL;
            old->User = NULL;

            elapsed.QuadPart = now.QuadPart - old->SampleQpc.QuadPart;
            seconds = SieQpcToSeconds(elapsed);
        }

        record->Pid = process->UniqueProcessId;
        record->ParentPid = process->InheritedFromUniqueProcessId;
        record->CreateTime = process->CreateTime;
        record->CpuTime = (ULONG64)process->UserTime.QuadPart + (ULONG64)process->KernelTime.QuadPart;
        record->ReadTransfer = (ULONG64)process->ReadTransferCount.QuadPart;
        record->WriteTransfer = (ULONG64)process->WriteTransferCount.QuadPart;
        record->SampleQpc = now;

        if (!record->SlowChecked)
        {
            SieRefreshSlow(record, process, now);
        }
        else
        {
            elapsed.QuadPart = now.QuadPart - record->SlowQpc.QuadPart;

            if (SieQpcToSeconds(elapsed) >= SIE_SLOW_REFRESH_SECONDS)
                SieRefreshSlow(record, process, now);
        }

        threadCount += process->NumberOfThreads;
        handleCount += process->HandleCount;

        SieJsonObjectBegin(&json, NULL);
        SieJsonUint(&json, "pid", (ULONG_PTR)record->Pid);
        SieJsonUint(&json, "parentId", (ULONG_PTR)record->ParentPid);
        SieWriteName(&json, record, process);
        SieWriteSlowFields(&json, record);
        SieJsonUint(&json, "priority", SieClassFromBasePriority(process->BasePriority));
        SieJsonInt(&json, "basePriority", process->BasePriority);
        SieJsonUint(&json, "sessionId", process->SessionId);
        SieJsonUint(&json, "threads", process->NumberOfThreads);
        SieJsonUint(&json, "handles", process->HandleCount);

        // CPU time is in 100ns units; dividing by elapsed time yields cores in use,
        // which can exceed 1 for multi-threaded processes.
        if (seconds > 0.0)
        {
            double usage = (double)SieDelta(record->CpuTime, old->CpuTime) / (seconds * 1.0e7);

            if (usage < 0.0)
                usage = 0.0;

            SieJsonDouble(&json, "cpu", usage);
            SieJsonUint(&json, "ioReadBytesPerSecond", (uint64_t)((double)SieDelta(record->ReadTransfer, old->ReadTransfer) / seconds));
            SieJsonUint(&json, "ioWriteBytesPerSecond", (uint64_t)((double)SieDelta(record->WriteTransfer, old->WriteTransfer) / seconds));
        }
        else
        {
            SieJsonNull(&json, "cpu");
            SieJsonNull(&json, "ioReadBytesPerSecond");
            SieJsonNull(&json, "ioWriteBytesPerSecond");
        }

        SieJsonDouble(&json, "cpuSeconds", (double)record->CpuTime / 1.0e7);
        SieJsonUint(&json, "privateBytes", (uint64_t)process->PrivatePageCount);
        SieJsonUint(&json, "workingSetBytes", (uint64_t)process->WorkingSetSize);
        SieJsonUint(&json, "privateWorkingSetBytes", process->WorkingSetPrivateSize);
        SieJsonUint(&json, "peakWorkingSetBytes", (uint64_t)process->PeakWorkingSetSize);
        SieJsonUint(&json, "virtualBytes", (uint64_t)process->VirtualSize);

        if (process->CreateTime.QuadPart)
            SieJsonUint(&json, "startTime", SieFileTimeToUnixMs(process->CreateTime));
        else
            SieJsonNull(&json, "startTime");

        SieJsonEnd(&json);

        i++;
        process = PH_NEXT_PROCESS(process);
    }

    SieJsonEnd(&json); // processes
    SieJsonUint(&json, "intervalMs", intervalMs);
    SieJsonEnd(&json);

    // Publish: the new records become the lookup table; the previous array,
    // emptied of the strings that were not carried over, becomes the spare.
    // (Strings of processes that still exist were moved into `current` above.)
    qsort(current, count, sizeof(SIE_PROCESS_RECORD), SieCompareRecords);
    SieClearRecords(previous, previousCount);
    SieSpareRecords = previous;
    SieSpareCapacity = SieRecordCapacity;
    SieRecords = current;
    SieRecordCapacity = currentCapacity;
    SieRecordCount = count;
    SieProcessCount = count;
    SieThreadCount = threadCount > ULONG_MAX ? ULONG_MAX : (ULONG)threadCount;
    SieHandleCount = handleCount;

    PhFree(buffer);
    SIE_LEAVE();
    return SieJsonDetach(&json);

Failure:
    PhFree(buffer);
    SIE_LEAVE();
    SieJsonDestroy(&json);
    return SieErrorDocument(SieNtToWin32(status));

InitFailure:
    SIE_LEAVE();
    SieJsonDestroy(&json);
    return SieErrorDocument(SieNtToWin32(SieGetInitializationStatus()));
}
