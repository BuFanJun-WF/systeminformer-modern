/*
 * Services: snapshot with cached configuration, details, and control.
 *
 * EnumServicesStatusEx returns the status of every service in one call; the
 * start type and binary path live behind a per-service RPC, so they are cached
 * and refreshed at most once a minute.
 */

#include "sie_internal.h"

#define SIE_CONFIG_REFRESH_SECONDS 60.0

typedef struct _SIE_SERVICE_CONFIG
{
    PWSTR Name;
    PWSTR BinaryPath;
    PWSTR Account;
    PWSTR Group;
    ULONG StartType;
    LARGE_INTEGER RefreshQpc;
} SIE_SERVICE_CONFIG, *PSIE_SERVICE_CONFIG;

static PSIE_SERVICE_CONFIG SieConfigs;
static ULONG SieConfigCount;
static ULONG SieConfigCapacity;

static int __cdecl SieCompareConfigs(const void *Left, const void *Right)
{
    return wcscmp(((PSIE_SERVICE_CONFIG)Left)->Name, ((PSIE_SERVICE_CONFIG)Right)->Name);
}

static VOID SieFreeConfig(PSIE_SERVICE_CONFIG Config)
{
    SieFreeString(Config->Name);
    SieFreeString(Config->BinaryPath);
    SieFreeString(Config->Account);
    SieFreeString(Config->Group);
}

// Finds the cached configuration of a service, refreshing it when stale.
static const SIE_SERVICE_CONFIG *SieGetServiceConfig(PCWSTR ServiceName, BOOLEAN *Fresh)
{
    SIE_SERVICE_CONFIG key;
    PSIE_SERVICE_CONFIG config;
    LARGE_INTEGER now;
    LARGE_INTEGER elapsed;
    SC_HANDLE serviceHandle = NULL;
    QUERY_SERVICE_CONFIGW *query = NULL;
    ULONG returnLength = 0;
    PWSTR name = NULL;
    PWSTR binaryPath = NULL;
    PWSTR account = NULL;
    PWSTR group = NULL;
    ULONG startType = 0;
    BOOLEAN ok = FALSE;

    key.Name = (PWSTR)ServiceName;
    config = (PSIE_SERVICE_CONFIG)bsearch(&key, SieConfigs, SieConfigCount, sizeof(SIE_SERVICE_CONFIG), SieCompareConfigs);
    now = SieQueryPerformanceCounter();

    if (config)
    {
        elapsed.QuadPart = now.QuadPart - config->RefreshQpc.QuadPart;

        if (SieQpcToSeconds(elapsed) < SIE_CONFIG_REFRESH_SECONDS)
        {
            *Fresh = TRUE;
            return config;
        }
    }

    if (NT_SUCCESS(PhOpenService(&serviceHandle, SERVICE_QUERY_CONFIG, ServiceName)))
    {
        query = (QUERY_SERVICE_CONFIGW *)PhAllocateSafe(8192);

        if (query && NT_SUCCESS(PhQueryServiceConfig(serviceHandle, query, 8192, &returnLength)))
        {
            startType = query->dwStartType;
            name = (PWSTR)ServiceName;
            binaryPath = query->lpBinaryPathName;
            account = query->lpServiceStartName;
            group = query->lpLoadOrderGroup;
            ok = TRUE;
        }

        PhCloseServiceHandle(serviceHandle);
    }

    if (config)
    {
        if (ok)
        {
            PWSTR newBinary = SieDuplicateString(binaryPath, (size_t)-1);
            PWSTR newAccount = SieDuplicateString(account, (size_t)-1);
            PWSTR newGroup = group ? SieDuplicateString(group, (size_t)-1) : NULL;

            if (newBinary && newAccount)
            {
                SieFreeString(config->BinaryPath);
                SieFreeString(config->Account);
                SieFreeString(config->Group);
                config->BinaryPath = newBinary;
                config->Account = newAccount;
                config->Group = newGroup;
                config->StartType = startType;
                config->RefreshQpc = now;
            }
            else
            {
                SieFreeString(newBinary);
                SieFreeString(newAccount);
                SieFreeString(newGroup);
            }
        }

        if (query)
            PhFree(query);

        // A stale entry that could not be refreshed keeps serving its old values.
        *Fresh = FALSE;
        return config;
    }

    if (query)
        PhFree(query);

    if (!ok)
        return NULL;

    // First time seen: add to the (sorted) cache.
    if (SieConfigCount == SieConfigCapacity)
    {
        ULONG capacity = SieConfigCapacity ? SieConfigCapacity * 2 : 64;
        PSIE_SERVICE_CONFIG configs = (PSIE_SERVICE_CONFIG)SieResizeMemory(SieConfigs, sizeof(SIE_SERVICE_CONFIG) * capacity);

        if (!configs)
            return NULL;

        SieConfigs = configs;
        SieConfigCapacity = capacity;
    }

    config = &SieConfigs[SieConfigCount];
    memset(config, 0, sizeof(*config));
    config->Name = SieDuplicateString(name, (size_t)-1);
    config->BinaryPath = SieDuplicateString(binaryPath, (size_t)-1);
    config->Account = SieDuplicateString(account, (size_t)-1);
    config->Group = group ? SieDuplicateString(group, (size_t)-1) : NULL;
    config->StartType = startType;
    config->RefreshQpc = now;

    if (!config->Name)
        return NULL;

    SieConfigCount++;
    qsort(SieConfigs, SieConfigCount, sizeof(SIE_SERVICE_CONFIG), SieCompareConfigs);
    *Fresh = TRUE;

    return (PSIE_SERVICE_CONFIG)bsearch(&key, SieConfigs, SieConfigCount, sizeof(SIE_SERVICE_CONFIG), SieCompareConfigs);
}

static char *SieServiceFailure(NTSTATUS Status)
{
    SIE_LEAVE();
    return SieErrorDocument(SieNtToWin32(Status));
}

char *sie_service_snapshot(void)
{
    SIE_JSON json;
    LPENUM_SERVICE_STATUS_PROCESSW services = NULL;
    ULONG count = 0;
    ULONG i;
    NTSTATUS status;

    SIE_ENTER();
    SieJsonInit(&json);

    if (!SieEnsureInitialized())
        return SieServiceFailure(SieGetInitializationStatus());

    if (!NT_SUCCESS(status = PhEnumServices(&services, &count)))
    {
        PhFree(services);
        return SieServiceFailure(status);
    }

    SieJsonObjectBegin(&json, NULL);
    SieJsonUint(&json, "timestamp", SieCurrentUnixMs());
    SieJsonArrayBegin(&json, "services");

    for (i = 0; i < count; i++)
    {
        LPENUM_SERVICE_STATUS_PROCESSW service = &services[i];
        const SIE_SERVICE_CONFIG *config;
        BOOLEAN fresh;

        config = SieGetServiceConfig(service->lpServiceName, &fresh);

        SieJsonObjectBegin(&json, NULL);
        SieJsonString(&json, "name", service->lpServiceName, (size_t)-1);
        SieJsonString(&json, "displayName", service->lpDisplayName, (size_t)-1);
        SieJsonUint(&json, "processId", service->ServiceStatusProcess.dwProcessId);
        SieJsonUint(&json, "state", service->ServiceStatusProcess.dwCurrentState);
        SieJsonUint(&json, "type", service->ServiceStatusProcess.dwServiceType);
        SieJsonUint(&json, "acceptedControls", service->ServiceStatusProcess.dwControlsAccepted);
        SieJsonUint(&json, "exitCode", service->ServiceStatusProcess.dwWin32ExitCode);

        if (config)
        {
            SieJsonUint(&json, "startType", config->StartType);
            SieJsonString(&json, "binaryPath", config->BinaryPath, (size_t)-1);
            SieJsonString(&json, "account", config->Account, (size_t)-1);
            SieJsonString(&json, "group", config->Group, (size_t)-1);
        }
        else
        {
            SieJsonNull(&json, "startType");
            SieJsonNull(&json, "binaryPath");
            SieJsonNull(&json, "account");
            SieJsonNull(&json, "group");
        }

        SieJsonEnd(&json);
    }

    SieJsonEnd(&json);
    SieJsonEnd(&json);

    PhFree(services);
    SIE_LEAVE();
    return SieJsonDetach(&json);
}

char *sie_service_details(const wchar_t *ServiceName)
{
    SIE_JSON json;
    SC_HANDLE serviceHandle = NULL;
    PPH_STRING description = NULL;
    QUERY_SERVICE_CONFIGW *query = NULL;
    ULONG returnLength = 0;
    BOOLEAN delayedAutoStart = FALSE;
    BOOLEAN delayedValid = FALSE;
    const SIE_SERVICE_CONFIG *config;
    BOOLEAN fresh;
    NTSTATUS status;

    SIE_ENTER();
    SieJsonInit(&json);

    if (!SieEnsureInitialized())
        return SieServiceFailure(SieGetInitializationStatus());

    if (!NT_SUCCESS(status = PhOpenService(&serviceHandle, SERVICE_QUERY_CONFIG, ServiceName)))
        return SieServiceFailure(status);

    description = PhGetServiceDescription(serviceHandle);
    delayedValid = NT_SUCCESS(PhGetServiceDelayedAutoStart(serviceHandle, &delayedAutoStart));
    query = (QUERY_SERVICE_CONFIGW *)PhAllocateSafe(8192);

    if (!query || !NT_SUCCESS(PhQueryServiceConfig(serviceHandle, query, 8192, &returnLength)))
    {
        if (query)
            PhFree(query);
        query = NULL;
    }

    config = SieGetServiceConfig(ServiceName, &fresh);

    SieJsonObjectBegin(&json, NULL);
    SieJsonString(&json, "name", ServiceName, (size_t)-1);

    if (query)
        SieJsonString(&json, "displayName", query->lpDisplayName, (size_t)-1);
    else
        SieJsonNull(&json, "displayName");

    SieJsonPhString(&json, "description", description);

    if (delayedValid)
        SieJsonBool(&json, "delayedAutoStart", delayedAutoStart ? 1 : 0);
    else
        SieJsonNull(&json, "delayedAutoStart");

    // lpDependencies is a REG_MULTI_SZ: a list of NUL-terminated names ending with an empty string.
    SieJsonArrayBegin(&json, "dependencies");

    if (query && query->lpDependencies)
    {
        PCWSTR dependency = query->lpDependencies;

        while (*dependency)
        {
            SieJsonString(&json, NULL, dependency, (size_t)-1);
            dependency += wcslen(dependency) + 1;
        }
    }

    SieJsonEnd(&json);

    if (query)
    {
        SieJsonString(&json, "binaryPath", query->lpBinaryPathName, (size_t)-1);
        SieJsonUint(&json, "startType", query->dwStartType);
        SieJsonUint(&json, "errorControl", query->dwErrorControl);
        SieJsonString(&json, "account", query->lpServiceStartName, (size_t)-1);
        SieJsonString(&json, "group", query->lpLoadOrderGroup, (size_t)-1);
    }
    else if (config)
    {
        SieJsonString(&json, "binaryPath", config->BinaryPath, (size_t)-1);
        SieJsonUint(&json, "startType", config->StartType);
        SieJsonNull(&json, "errorControl");
        SieJsonString(&json, "account", config->Account, (size_t)-1);
        SieJsonString(&json, "group", config->Group, (size_t)-1);
    }

    SieJsonEnd(&json);

    if (query)
        PhFree(query);
    if (description)
        PhDereferenceObject(description);
    PhCloseServiceHandle(serviceHandle);

    SIE_LEAVE();
    return SieJsonDetach(&json);
}

int32_t sie_service_control(const wchar_t *ServiceName, int32_t Action)
{
    SC_HANDLE serviceHandle = NULL;
    ACCESS_MASK access;
    NTSTATUS status;
    ULONG attempts;

    // The lock only has to cover initialization: the control calls below never
    // touch engine state, and a restart waits for the service to stop first.
    SIE_ENTER();

    if (!SieEnsureInitialized())
    {
        ULONG failure = SieNtToWin32(SieGetInitializationStatus());
        SIE_LEAVE();
        return (int32_t)failure;
    }

    SIE_LEAVE();

    switch (Action)
    {
    case SIE_SERVICE_START:
        access = SERVICE_START;
        break;
    case SIE_SERVICE_RESTART:
        access = SERVICE_START | SERVICE_STOP | SERVICE_QUERY_STATUS;
        break;
    case SIE_SERVICE_STOP:
    case SIE_SERVICE_PAUSE:
    case SIE_SERVICE_CONTINUE:
        access = SERVICE_STOP;
        break;
    case SIE_SERVICE_DELETE:
        access = DELETE;
        break;
    default:
        return ERROR_INVALID_PARAMETER;
    }

    if (!NT_SUCCESS(status = PhOpenService(&serviceHandle, access, ServiceName)))
        return (int32_t)SieNtToWin32(status);

    switch (Action)
    {
    case SIE_SERVICE_START:
        status = PhStartService(serviceHandle, 0, NULL);
        break;
    case SIE_SERVICE_STOP:
        status = PhStopService(serviceHandle);
        break;
    case SIE_SERVICE_RESTART:
        // Stopping a service that is already stopped is not an error here.
        status = PhStopService(serviceHandle);

        if (!NT_SUCCESS(status) && SieNtToWin32(status) == ERROR_SERVICE_NOT_ACTIVE)
            status = STATUS_SUCCESS;

        if (NT_SUCCESS(status))
        {
            SERVICE_STATUS_PROCESS serviceStatus;

            // Give the service up to 30 seconds to stop, then start it again.
            for (attempts = 0; attempts < 150; attempts++)
            {
                if (NT_SUCCESS(PhQueryServiceStatus(serviceHandle, &serviceStatus)) &&
                    serviceStatus.dwCurrentState == SERVICE_STOPPED)
                    break;

                Sleep(200);
            }

            status = PhStartService(serviceHandle, 0, NULL);
        }

        break;
    case SIE_SERVICE_PAUSE:
        status = PhPauseService(serviceHandle);
        break;
    case SIE_SERVICE_CONTINUE:
        status = PhContinueService(serviceHandle);
        break;
    case SIE_SERVICE_DELETE:
        status = PhDeleteService(serviceHandle);
        break;
    }

    PhCloseServiceHandle(serviceHandle);

    return (int32_t)SieNtToWin32(status);
}
