/*
 * On-demand process queries: details, threads and modules.
 */

#include "process_internal.h"

static HANDLE SieOpenForQuery(HANDLE Pid)
{
    HANDLE processHandle;

    // Reading the PEB (command line, loader data) wants PROCESS_VM_READ; fall
    // back to the limited right when the caller cannot have it.
    if (NT_SUCCESS(PhOpenProcess(&processHandle, PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_VM_READ, Pid)))
        return processHandle;

    if (NT_SUCCESS(PhOpenProcess(&processHandle, PROCESS_QUERY_LIMITED_INFORMATION, Pid)))
        return processHandle;

    return NULL;
}

char *sie_process_details(sie_pid_t ProcessId)
{
    SIE_JSON json;
    PVOID buffer = NULL;
    PSYSTEM_PROCESS_INFORMATION process;
    PSIE_PROCESS_RECORD record;
    HANDLE processHandle = NULL;
    PPH_STRING commandLine = NULL;
    PPH_STRING packageFullName = NULL;
    PH_IMAGE_VERSION_INFO versionInfo;
    NTSTATUS status = STATUS_SUCCESS;

    SIE_ENTER();
    SieJsonInit(&json);
    memset(&versionInfo, 0, sizeof(versionInfo));

    if (!SieEnsureInitialized())
        goto InitFailure;

    if (!NT_SUCCESS(status = PhEnumProcesses(&buffer)))
        goto Failure;

    process = SieFindProcessInformation(buffer, (HANDLE)(ULONG_PTR)ProcessId);

    if (!process)
    {
        status = STATUS_INVALID_CID;
        goto Failure;
    }

    record = SieFindRecord(SieRecords, SieRecordCount, (HANDLE)(ULONG_PTR)ProcessId, &process->CreateTime);
    processHandle = SieOpenForQuery(process->UniqueProcessId);

    if (processHandle)
    {
        PhGetProcessCommandLine(processHandle, &commandLine);
        packageFullName = PhGetProcessPackageFullName(processHandle);
    }

    SieJsonObjectBegin(&json, NULL);
    SieJsonUint(&json, "pid", (ULONG_PTR)process->UniqueProcessId);

    if (record)
        SieJsonString(&json, "name", record->Name, (size_t)-1);

    if (!record || !record->Name)
    {
        if ((ULONG_PTR)process->UniqueProcessId == 0)
            SieJsonString(&json, "name", L"System Idle Process", (size_t)-1);
        else if ((ULONG_PTR)process->UniqueProcessId == 4)
            SieJsonString(&json, "name", L"System", (size_t)-1);
        else if (process->ImageName.Length)
            SieJsonString(&json, "name", process->ImageName.Buffer, process->ImageName.Length / sizeof(WCHAR));
        else
            SieJsonNull(&json, "name");
    }

    if (record)
    {
        SieWriteSlowFields(&json, record);
        SieJsonString(&json, "sid", record->Sid, (size_t)-1);
    }

    SieJsonPhString(&json, "commandLine", commandLine);
    SieJsonPhString(&json, "packageFullName", packageFullName);
    SieJsonUint(&json, "parentId", (ULONG_PTR)process->InheritedFromUniqueProcessId);
    SieJsonUint(&json, "priority", SieClassFromBasePriority(process->BasePriority));
    SieJsonInt(&json, "basePriority", process->BasePriority);
    SieJsonUint(&json, "sessionId", process->SessionId);
    SieJsonUint(&json, "threads", process->NumberOfThreads);
    SieJsonUint(&json, "handles", process->HandleCount);

    if (process->CreateTime.QuadPart)
        SieJsonUint(&json, "startTime", SieFileTimeToUnixMs(process->CreateTime));
    else
        SieJsonNull(&json, "startTime");

    SieJsonDouble(&json, "kernelSeconds", (double)process->KernelTime.QuadPart / 1.0e7);
    SieJsonDouble(&json, "userSeconds", (double)process->UserTime.QuadPart / 1.0e7);
    SieJsonUint(&json, "readBytes", (uint64_t)process->ReadTransferCount.QuadPart);
    SieJsonUint(&json, "writeBytes", (uint64_t)process->WriteTransferCount.QuadPart);
    SieJsonUint(&json, "otherBytes", (uint64_t)process->OtherTransferCount.QuadPart);
    SieJsonUint(&json, "privateBytes", (uint64_t)process->PrivatePageCount);
    SieJsonUint(&json, "workingSetBytes", (uint64_t)process->WorkingSetSize);
    SieJsonUint(&json, "privateWorkingSetBytes", process->WorkingSetPrivateSize);
    SieJsonUint(&json, "peakWorkingSetBytes", (uint64_t)process->PeakWorkingSetSize);
    SieJsonUint(&json, "virtualBytes", (uint64_t)process->VirtualSize);

    // Image file version information; needs read access to the image file.
    SieJsonObjectBegin(&json, "file");

    if (record && record->Path && NT_SUCCESS(PhInitializeImageVersionInfo(&versionInfo, record->Path)))
    {
        SieJsonPhString(&json, "companyName", versionInfo.CompanyName);
        SieJsonPhString(&json, "fileDescription", versionInfo.FileDescription);
        SieJsonPhString(&json, "fileVersion", versionInfo.FileVersion);
        SieJsonPhString(&json, "productName", versionInfo.ProductName);
        PhDeleteImageVersionInfo(&versionInfo);
    }

    SieJsonEnd(&json);
    SieJsonEnd(&json);

    if (packageFullName)
        PhDereferenceObject(packageFullName);
    if (commandLine)
        PhDereferenceObject(commandLine);
    if (processHandle)
        NtClose(processHandle);

    PhFree(buffer);
    SIE_LEAVE();
    return SieJsonDetach(&json);

Failure:
    if (processHandle)
        NtClose(processHandle);
    PhFree(buffer);
    SIE_LEAVE();
    SieJsonDestroy(&json);
    return SieErrorDocument(SieNtToWin32(status));

InitFailure:
    SIE_LEAVE();
    SieJsonDestroy(&json);
    return SieErrorDocument(SieNtToWin32(SieGetInitializationStatus()));
}

char *sie_process_threads(sie_pid_t ProcessId)
{
    SIE_JSON json;
    PVOID buffer = NULL;
    PSYSTEM_PROCESS_INFORMATION process;
    PSYSTEM_THREAD_INFORMATION thread;
    ULONG i;
    NTSTATUS status = STATUS_SUCCESS;

    SIE_ENTER();
    SieJsonInit(&json);

    if (!SieEnsureInitialized())
        goto InitFailure;

    if (!NT_SUCCESS(status = PhEnumProcesses(&buffer)))
        goto Failure;

    process = SieFindProcessInformation(buffer, (HANDLE)(ULONG_PTR)ProcessId);

    if (!process)
    {
        status = STATUS_INVALID_CID;
        goto Failure;
    }

    SieJsonArrayBegin(&json, NULL);
    thread = process->Threads;

    for (i = 0; i < process->NumberOfThreads; i++, thread++)
    {
        SieJsonObjectBegin(&json, NULL);
        SieJsonUint(&json, "tid", (ULONG_PTR)thread->ClientId.UniqueThread);
        SieJsonDouble(&json, "kernelSeconds", (double)thread->KernelTime.QuadPart / 1.0e7);
        SieJsonDouble(&json, "userSeconds", (double)thread->UserTime.QuadPart / 1.0e7);

        if (thread->CreateTime.QuadPart)
            SieJsonUint(&json, "createTime", SieFileTimeToUnixMs(thread->CreateTime));
        else
            SieJsonNull(&json, "createTime");

        SieJsonInt(&json, "basePriority", thread->BasePriority);
        SieJsonInt(&json, "priority", thread->Priority);
        SieJsonUint(&json, "contextSwitches", thread->ContextSwitches);
        SieJsonUint(&json, "state", thread->ThreadState);
        SieJsonUint(&json, "waitReason", thread->WaitReason);
        SieJsonHex(&json, "startAddress", (ULONG_PTR)thread->StartAddress);
        SieJsonEnd(&json);
    }

    SieJsonEnd(&json);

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

// ---- modules ---------------------------------------------------------------

typedef struct _SIE_MODULE_ENTRY
{
    PWSTR Name;
    PWSTR FileName;
    ULONG_PTR BaseAddress;
    ULONG Size;
    USHORT LoadCount;
    ULONG Type;
} SIE_MODULE_ENTRY, *PSIE_MODULE_ENTRY;

typedef struct _SIE_MODULE_CONTEXT
{
    PSIE_MODULE_ENTRY Entries;
    ULONG Count;
    ULONG Capacity;
} SIE_MODULE_CONTEXT, *PSIE_MODULE_CONTEXT;

static BOOLEAN NTAPI SieModuleCallback(PPH_MODULE_INFO Module, PVOID Context)
{
    PSIE_MODULE_CONTEXT context = (PSIE_MODULE_CONTEXT)Context;
    PSIE_MODULE_ENTRY entry;

    if (context->Count == context->Capacity)
    {
        ULONG capacity = context->Capacity ? context->Capacity * 2 : 64;
        PSIE_MODULE_ENTRY entries = (PSIE_MODULE_ENTRY)SieResizeMemory(context->Entries, sizeof(SIE_MODULE_ENTRY) * capacity);

        if (!entries)
            return FALSE;

        context->Entries = entries;
        context->Capacity = capacity;
    }

    entry = &context->Entries[context->Count++];
    entry->Name = SieDuplicatePhString(Module->Name);
    entry->FileName = SieDuplicatePhString(Module->FileName);
    entry->BaseAddress = (ULONG_PTR)Module->BaseAddress;
    entry->Size = Module->Size;
    entry->LoadCount = Module->LoadCount;
    entry->Type = Module->Type;

    return TRUE;
}

static int __cdecl SieCompareModules(const void *Left, const void *Right)
{
    ULONG_PTR left = ((PSIE_MODULE_ENTRY)Left)->BaseAddress;
    ULONG_PTR right = ((PSIE_MODULE_ENTRY)Right)->BaseAddress;

    if (left < right)
        return -1;

    if (left > right)
        return 1;

    return 0;
}

static VOID SieFreeModules(SIE_MODULE_CONTEXT *Context)
{
    ULONG i;

    for (i = 0; i < Context->Count; i++)
    {
        SieFreeString(Context->Entries[i].Name);
        SieFreeString(Context->Entries[i].FileName);
    }

    HeapFree(GetProcessHeap(), 0, Context->Entries);
}

char *sie_process_modules(sie_pid_t ProcessId)
{
    SIE_JSON json;
    HANDLE processHandle = NULL;
    SIE_MODULE_CONTEXT context = { 0 };
    ULONG i;
    NTSTATUS status;

    SIE_ENTER();
    SieJsonInit(&json);

    if (!SieEnsureInitialized())
        goto InitFailure;

    // The idle and system processes have no loader module list; enumerating
    // their mapped images is not meaningful, so report none.
    if (ProcessId <= 4)
    {
        SIE_LEAVE();
        SieJsonArrayBegin(&json, NULL);
        SieJsonEnd(&json);
        return SieJsonDetach(&json);
    }

    processHandle = SieOpenForQuery((HANDLE)(ULONG_PTR)ProcessId);

    if (!processHandle)
    {
        status = STATUS_INVALID_CID;
        goto Failure;
    }

    status = PhEnumGenericModules(
        (HANDLE)(ULONG_PTR)ProcessId,
        processHandle,
        PH_ENUM_GENERIC_MAPPED_IMAGES,
        SieModuleCallback,
        &context
        );

    if (!NT_SUCCESS(status))
    {
        // Without PROCESS_VM_READ the loader list is off limits; fall back to
        // walking the virtual memory for mapped images. Start from a clean list.
        SieFreeModules(&context);
        memset(&context, 0, sizeof(context));
        status = PhEnumGenericModules(
            (HANDLE)(ULONG_PTR)ProcessId,
            processHandle,
            PH_ENUM_GENERIC_LIMITED_MODULES,
            SieModuleCallback,
            &context
            );
    }

    if (!NT_SUCCESS(status))
        goto Failure;

    qsort(context.Entries, context.Count, sizeof(SIE_MODULE_ENTRY), SieCompareModules);

    SieJsonArrayBegin(&json, NULL);

    for (i = 0; i < context.Count; i++)
    {
        PSIE_MODULE_ENTRY entry = &context.Entries[i];

        SieJsonObjectBegin(&json, NULL);
        SieJsonString(&json, "name", entry->Name, (size_t)-1);
        SieJsonString(&json, "fileName", entry->FileName, (size_t)-1);
        SieJsonHex(&json, "baseAddress", entry->BaseAddress);
        SieJsonUint(&json, "size", entry->Size);
        SieJsonInt(&json, "loadCount", entry->LoadCount);
        SieJsonUint(&json, "type", entry->Type);
        SieJsonEnd(&json);
    }

    SieJsonEnd(&json);

    SieFreeModules(&context);
    NtClose(processHandle);
    SIE_LEAVE();
    return SieJsonDetach(&json);

Failure:
    SieFreeModules(&context);
    if (processHandle)
        NtClose(processHandle);
    SIE_LEAVE();
    SieJsonDestroy(&json);
    return SieErrorDocument(SieNtToWin32(status));

InitFailure:
    SIE_LEAVE();
    SieJsonDestroy(&json);
    return SieErrorDocument(SieNtToWin32(SieGetInitializationStatus()));
}
