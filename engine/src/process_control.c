/*
 * Process control: terminate (optionally the whole tree), suspend, resume and
 * priority class. Results are Win32 error codes; ERROR_SUCCESS means the
 * operation was issued (termination itself is asynchronous).
 *
 * The engine lock guards only the snapshot state. It is released before the
 * control calls themselves so a slow operation never stalls other queries.
 */

#include "process_internal.h"

// Takes the lock and performs lazy initialization. On failure leaves the lock released.
#define SIE_INIT_ACTION(failValue) \
    SIE_ENTER(); \
    if (!SieEnsureInitialized()) \
    { \
        ULONG _failure = SieNtToWin32(SieGetInitializationStatus()); \
        SIE_LEAVE(); \
        return (failValue); \
    }

static ULONG SieTerminateOne(HANDLE Pid)
{
    HANDLE processHandle;
    NTSTATUS status;

    if (!NT_SUCCESS(status = PhOpenProcess(&processHandle, PROCESS_TERMINATE, Pid)))
        return SieNtToWin32(status);

    status = PhTerminateProcess(processHandle, 1);
    NtClose(processHandle);

    return SieNtToWin32(status);
}

int32_t sie_process_terminate(sie_pid_t ProcessId, int32_t Tree)
{
    HANDLE target = (HANDLE)(ULONG_PTR)ProcessId;
    HANDLE *order = NULL;
    ULONG ordered = 0;
    ULONG scanned = 0;
    ULONG i;
    ULONG result;

    SIE_INIT_ACTION(SieNtToWin32(STATUS_UNSUCCESSFUL));

    if (Tree)
    {
        // Copy the descendants of the target from the last snapshot (parents
        // before children), then release the lock before terminating anything.
        order = (HANDLE *)HeapAlloc(GetProcessHeap(), 0, sizeof(HANDLE) * (SieRecordCount + 1));

        if (order)
        {
            order[ordered++] = target;

            while (scanned < ordered)
            {
                HANDLE parent = order[scanned++];

                for (i = 0; i < SieRecordCount; i++)
                {
                    HANDLE pid = SieRecords[i].Pid;
                    ULONG j;
                    BOOLEAN present = FALSE;

                    if (SieRecords[i].ParentPid != parent || (ULONG_PTR)pid <= 4)
                        continue;

                    // Parent links can form cycles once PIDs are reused; never queue twice.
                    for (j = 0; j < ordered; j++)
                    {
                        if (order[j] == pid)
                        {
                            present = TRUE;
                            break;
                        }
                    }

                    if (!present)
                        order[ordered++] = pid;
                }
            }
        }
    }

    SIE_LEAVE();

    // order[0] is the target itself; it goes last so children go first.
    if (order)
    {
        for (i = ordered; i > 1; i--)
            SieTerminateOne(order[i - 1]);

        HeapFree(GetProcessHeap(), 0, order);
    }

    result = SieTerminateOne(target);

    return (int32_t)result;
}

int32_t sie_process_suspend(sie_pid_t ProcessId)
{
    HANDLE processHandle;
    NTSTATUS status;

    SIE_INIT_ACTION(SieNtToWin32(STATUS_UNSUCCESSFUL));
    SIE_LEAVE();

    if (NT_SUCCESS(status = PhOpenProcess(&processHandle, PROCESS_SUSPEND_RESUME, (HANDLE)(ULONG_PTR)ProcessId)))
    {
        status = PhSuspendProcess(processHandle);
        NtClose(processHandle);
    }

    return (int32_t)SieNtToWin32(status);
}

int32_t sie_process_resume(sie_pid_t ProcessId)
{
    HANDLE processHandle;
    NTSTATUS status;

    SIE_INIT_ACTION(SieNtToWin32(STATUS_UNSUCCESSFUL));
    SIE_LEAVE();

    if (NT_SUCCESS(status = PhOpenProcess(&processHandle, PROCESS_SUSPEND_RESUME, (HANDLE)(ULONG_PTR)ProcessId)))
    {
        status = PhResumeProcess(processHandle);
        NtClose(processHandle);
    }

    return (int32_t)SieNtToWin32(status);
}

int32_t sie_process_set_priority(sie_pid_t ProcessId, int32_t Priority)
{
    HANDLE processHandle;
    NTSTATUS status;
    UCHAR priorityClass;

    switch (Priority)
    {
    case SIE_PRIORITY_IDLE:
        priorityClass = SIE_CLASS_IDLE;
        break;
    case SIE_PRIORITY_BELOW_NORMAL:
        priorityClass = SIE_CLASS_BELOW_NORMAL;
        break;
    case SIE_PRIORITY_NORMAL:
        priorityClass = SIE_CLASS_NORMAL;
        break;
    case SIE_PRIORITY_ABOVE_NORMAL:
        priorityClass = SIE_CLASS_ABOVE_NORMAL;
        break;
    case SIE_PRIORITY_HIGH:
        priorityClass = SIE_CLASS_HIGH;
        break;
    case SIE_PRIORITY_REALTIME:
        priorityClass = SIE_CLASS_REALTIME;
        break;
    default:
        return ERROR_INVALID_PARAMETER;
    }

    SIE_INIT_ACTION(SieNtToWin32(STATUS_UNSUCCESSFUL));
    SIE_LEAVE();

    if (NT_SUCCESS(status = PhOpenProcess(&processHandle, PROCESS_SET_INFORMATION, (HANDLE)(ULONG_PTR)ProcessId)))
    {
        status = PhSetProcessPriorityClass(processHandle, priorityClass);
        NtClose(processHandle);
    }

    return (int32_t)SieNtToWin32(status);
}
