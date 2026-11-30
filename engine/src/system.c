/*
 * System-wide sampling: per-processor CPU usage, memory, I/O throughput.
 *
 * Counters exposed by the kernel are cumulative (time since boot, bytes since
 * boot), so every figure here is a delta against the previous call. The first
 * call after loading reports null for rates and simply stores the baseline.
 */

#include "sie_internal.h"

typedef struct _SIE_CPU_SAMPLE
{
    ULONG64 Kernel;
    ULONG64 User;
    ULONG64 Idle;
} SIE_CPU_SAMPLE;

static SIE_CPU_SAMPLE *SieCpuPrevious;
static ULONG SieCpuPreviousCount;
static BOOLEAN SieCpuValid;

static LARGE_INTEGER SieIoPreviousQpc;
static ULONG64 SieIoRead;
static ULONG64 SieIoWrite;
static ULONG64 SieIoOther;
static BOOLEAN SieIoValid;

// Filled in by process.c after every process snapshot; declared in sie_internal.h.

// KernelTime includes IdleTime; this yields time actually spent in kernel mode.
static ULONG64 SieKernelActiveTime(const SYSTEM_PROCESSOR_PERFORMANCE_INFORMATION *Cpu)
{
    if (Cpu->KernelTime.QuadPart <= Cpu->IdleTime.QuadPart)
        return 0;

    return (ULONG64)(Cpu->KernelTime.QuadPart - Cpu->IdleTime.QuadPart);
}

static NTSTATUS SieQueryProcessorPerformance(PSYSTEM_PROCESSOR_PERFORMANCE_INFORMATION Buffer)
{
    USHORT group;
    USHORT offset = 0;
    NTSTATUS status = STATUS_SUCCESS;

    if (PhSystemProcessorInformation.SingleProcessorGroup)
    {
        return NtQuerySystemInformation(
            SystemProcessorPerformanceInformation,
            Buffer,
            sizeof(SYSTEM_PROCESSOR_PERFORMANCE_INFORMATION) * PhSystemProcessorInformation.NumberOfProcessors,
            NULL
            );
    }

    // More than 64 logical processors: one query per processor group.
    for (group = 0; group < PhSystemProcessorInformation.NumberOfProcessorGroups; group++)
    {
        USHORT activeCount = (USHORT)PhGetActiveProcessorCount(group);
        PSYSTEM_PROCESSOR_PERFORMANCE_INFORMATION slot = &Buffer[offset];

        status = NtQuerySystemInformationEx(
            SystemProcessorPerformanceInformation,
            &group,
            sizeof(group),
            slot,
            sizeof(SYSTEM_PROCESSOR_PERFORMANCE_INFORMATION) * activeCount,
            NULL
            );

        if (!NT_SUCCESS(status))
            memset(slot, 0, sizeof(SYSTEM_PROCESSOR_PERFORMANCE_INFORMATION) * activeCount);

        offset = (USHORT)(offset + activeCount);
    }

    return status;
}

// Saturating subtraction of cumulative counters.
static ULONG64 SieDelta(ULONG64 Current, ULONG64 Previous)
{
    return Current > Previous ? Current - Previous : 0;
}

static char *SieSummaryExit(SIE_JSON *Json, PVOID Buffer, NTSTATUS Status)
{
    PhFree(Buffer);
    SIE_LEAVE();

    if (NT_SUCCESS(Status))
        return SieJsonDetach(Json);

    SieJsonDestroy(Json);
    return SieErrorDocument(SieNtToWin32(Status));
}

char *sie_system_summary(void)
{
    SIE_JSON json;
    PSYSTEM_PROCESSOR_PERFORMANCE_INFORMATION cpus = NULL;
    SYSTEM_PERFORMANCE_INFORMATION perf;
    LARGE_INTEGER now;
    LARGE_INTEGER elapsed;
    double seconds;
    ULONG count;
    ULONG i;
    ULONG64 pageSize;
    ULONG64 kernelTotal = 0;
    ULONG64 userTotal = 0;
    ULONG64 idleTotal = 0;
    ULONG64 kernelPrevious = 0;
    ULONG64 userPrevious = 0;
    ULONG64 idlePrevious = 0;
    BOOLEAN cpuValid;
    NTSTATUS status;

    SIE_ENTER();
    SieJsonInit(&json);
    memset(&perf, 0, sizeof(perf));

    if (!SieEnsureInitialized())
        return SieSummaryExit(&json, NULL, SieGetInitializationStatus());

    count = PhSystemProcessorInformation.NumberOfProcessors;
    cpus = PhAllocateSafe(sizeof(SYSTEM_PROCESSOR_PERFORMANCE_INFORMATION) * count);

    if (!cpus)
        return SieSummaryExit(&json, NULL, STATUS_NO_MEMORY);

    status = SieQueryProcessorPerformance(cpus);

    if (!NT_SUCCESS(status))
        return SieSummaryExit(&json, cpus, status);

    if (!NT_SUCCESS(NtQuerySystemInformation(SystemPerformanceInformation, &perf, sizeof(perf), NULL)))
        memset(&perf, 0, sizeof(perf));

    now = SieQueryPerformanceCounter();
    elapsed.QuadPart = now.QuadPart - SieIoPreviousQpc.QuadPart;
    seconds = SieIoValid ? SieQpcToSeconds(elapsed) : 0.0;
    cpuValid = SieCpuValid && SieCpuPreviousCount == count && seconds > 0.0;
    pageSize = PhSystemBasicInformation.PageSize;

    SieJsonObjectBegin(&json, NULL);
    SieJsonUint(&json, "timestamp", SieCurrentUnixMs());
    SieJsonUint(&json, "intervalMs", (uint64_t)(seconds * 1000.0));

    SieJsonObjectBegin(&json, "cpu");
    SieJsonArrayBegin(&json, "cores");

    for (i = 0; i < count; i++)
    {
        ULONG64 kernel = SieKernelActiveTime(&cpus[i]);
        ULONG64 user = (ULONG64)cpus[i].UserTime.QuadPart;
        ULONG64 idle = (ULONG64)cpus[i].IdleTime.QuadPart;

        kernelTotal += kernel;
        userTotal += user;
        idleTotal += idle;

        SieJsonObjectBegin(&json, NULL);

        if (cpuValid)
        {
            ULONG64 dKernel = SieDelta(kernel, SieCpuPrevious[i].Kernel);
            ULONG64 dUser = SieDelta(user, SieCpuPrevious[i].User);
            ULONG64 dIdle = SieDelta(idle, SieCpuPrevious[i].Idle);
            ULONG64 total = dKernel + dUser + dIdle;

            kernelPrevious += SieCpuPrevious[i].Kernel;
            userPrevious += SieCpuPrevious[i].User;
            idlePrevious += SieCpuPrevious[i].Idle;

            if (total)
            {
                SieJsonDouble(&json, "usage", (double)(dKernel + dUser) / (double)total);
                SieJsonDouble(&json, "kernel", (double)dKernel / (double)total);
                SieJsonDouble(&json, "user", (double)dUser / (double)total);
            }
            else
            {
                SieJsonDouble(&json, "usage", 0.0);
                SieJsonDouble(&json, "kernel", 0.0);
                SieJsonDouble(&json, "user", 0.0);
            }
        }
        else
        {
            SieJsonNull(&json, "usage");
            SieJsonNull(&json, "kernel");
            SieJsonNull(&json, "user");
        }

        SieJsonEnd(&json);
    }

    SieJsonEnd(&json); // cores

    if (cpuValid)
    {
        ULONG64 dKernel = SieDelta(kernelTotal, kernelPrevious);
        ULONG64 dUser = SieDelta(userTotal, userPrevious);
        ULONG64 dIdle = SieDelta(idleTotal, idlePrevious);
        ULONG64 total = dKernel + dUser + dIdle;

        SieJsonDouble(&json, "usage", total ? (double)(dKernel + dUser) / (double)total : 0.0);
        SieJsonDouble(&json, "kernel", total ? (double)dKernel / (double)total : 0.0);
        SieJsonDouble(&json, "user", total ? (double)dUser / (double)total : 0.0);
    }
    else
    {
        SieJsonNull(&json, "usage");
        SieJsonNull(&json, "kernel");
        SieJsonNull(&json, "user");
    }

    SieJsonEnd(&json); // cpu

    SieJsonObjectBegin(&json, "memory");
    SieJsonUint(&json, "total", (uint64_t)PhSystemBasicInformation.NumberOfPhysicalPages * pageSize);
    SieJsonUint(&json, "available", (uint64_t)perf.AvailablePages * pageSize);
    SieJsonUint(&json, "committed", (uint64_t)perf.CommittedPages * pageSize);
    SieJsonUint(&json, "commitLimit", (uint64_t)perf.CommitLimit * pageSize);
    SieJsonUint(&json, "cached", (uint64_t)perf.ResidentSystemCachePage * pageSize);
    SieJsonUint(&json, "pagedPool", (uint64_t)perf.PagedPoolPages * pageSize);
    SieJsonUint(&json, "nonPagedPool", (uint64_t)perf.NonPagedPoolPages * pageSize);
    SieJsonEnd(&json);

    SieJsonObjectBegin(&json, "io");

    if (SieIoValid && seconds > 0.0)
    {
        SieJsonUint(&json, "readBytesPerSecond", (uint64_t)((double)SieDelta((ULONG64)perf.IoReadTransferCount.QuadPart, SieIoRead) / seconds));
        SieJsonUint(&json, "writeBytesPerSecond", (uint64_t)((double)SieDelta((ULONG64)perf.IoWriteTransferCount.QuadPart, SieIoWrite) / seconds));
        SieJsonUint(&json, "otherBytesPerSecond", (uint64_t)((double)SieDelta((ULONG64)perf.IoOtherTransferCount.QuadPart, SieIoOther) / seconds));
    }
    else
    {
        SieJsonNull(&json, "readBytesPerSecond");
        SieJsonNull(&json, "writeBytesPerSecond");
        SieJsonNull(&json, "otherBytesPerSecond");
    }

    SieJsonEnd(&json);

    SieJsonUint(&json, "uptimeSeconds", GetTickCount64() / 1000);
    SieJsonUint(&json, "processes", SieProcessCount);
    SieJsonUint(&json, "threads", SieThreadCount);
    SieJsonUint(&json, "handles", SieHandleCount);
    SieJsonEnd(&json);

    // Publish this sample as the next baseline.
    if (!SieCpuPrevious || SieCpuPreviousCount != count)
    {
        PhFree(SieCpuPrevious);
        SieCpuPrevious = NULL;
        SieCpuPreviousCount = 0;

        SieCpuPrevious = PhAllocateSafe(sizeof(SIE_CPU_SAMPLE) * count);

        if (SieCpuPrevious)
            SieCpuPreviousCount = count;
    }

    if (SieCpuPrevious)
    {
        for (i = 0; i < count; i++)
        {
            SieCpuPrevious[i].Kernel = SieKernelActiveTime(&cpus[i]);
            SieCpuPrevious[i].User = (ULONG64)cpus[i].UserTime.QuadPart;
            SieCpuPrevious[i].Idle = (ULONG64)cpus[i].IdleTime.QuadPart;
        }

        SieCpuValid = TRUE;
    }

    SieIoPreviousQpc = now;
    SieIoRead = (ULONG64)perf.IoReadTransferCount.QuadPart;
    SieIoWrite = (ULONG64)perf.IoWriteTransferCount.QuadPart;
    SieIoOther = (ULONG64)perf.IoOtherTransferCount.QuadPart;
    SieIoValid = TRUE;

    return SieSummaryExit(&json, cpus, STATUS_SUCCESS);
}
