"""Smoke test for si_engine.dll: calls every read-only export and prints timing."""
import ctypes
import json
import sys
import time

dll_path = sys.argv[1]
dll = ctypes.CDLL(dll_path)
dll.sie_free.argtypes = [ctypes.c_void_p]
dll.sie_free.restype = None
for name in ("sie_library_info", "sie_system_summary", "sie_process_snapshot", "sie_service_snapshot",
             "sie_network_snapshot"):
    getattr(dll, name).restype = ctypes.c_void_p
for name in ("sie_process_details", "sie_process_threads", "sie_process_modules"):
    fn = getattr(dll, name)
    fn.argtypes = [ctypes.c_uint32]
    fn.restype = ctypes.c_void_p
dll.sie_service_details.argtypes = [ctypes.c_wchar_p]
dll.sie_service_details.restype = ctypes.c_void_p
dll.sie_status_message.argtypes = [ctypes.c_int32]
dll.sie_status_message.restype = ctypes.c_void_p
dll.sie_abi_version.restype = ctypes.c_uint32
dll.sie_process_terminate.argtypes = [ctypes.c_uint32, ctypes.c_int32]
dll.sie_process_suspend.argtypes = [ctypes.c_uint32]
dll.sie_process_set_priority.argtypes = [ctypes.c_uint32, ctypes.c_int32]
dll.sie_service_control.argtypes = [ctypes.c_wchar_p, ctypes.c_int32]
dll.sie_network_close.argtypes = [ctypes.c_wchar_p, ctypes.c_wchar_p, ctypes.c_uint16,
                                  ctypes.c_wchar_p, ctypes.c_uint16]
for name in ("sie_process_terminate", "sie_process_suspend", "sie_service_control", "sie_network_close"):
    getattr(dll, name).restype = ctypes.c_int32


def call(name, *args):
    fn = getattr(dll, name)
    ptr = fn(*args)
    if not ptr:
        raise RuntimeError(f"{name} returned NULL")
    raw = ctypes.string_at(ptr).decode("utf-8")
    dll.sie_free(ptr)
    return json.loads(raw)


def timed(label, name, *args):
    start = time.perf_counter()
    doc = call(name, *args)
    ms = (time.perf_counter() - start) * 1000
    size = len(json.dumps(doc, ensure_ascii=False))
    print(f"{label:<22} {ms:8.2f} ms  {size / 1024:8.1f} KiB")
    return doc


print("abi", dll.sie_abi_version())
info = timed("library_info", "sie_library_info")
print(json.dumps(info, ensure_ascii=False, indent=1))

timed("system_summary #1", "sie_system_summary")
time.sleep(1)
summary = timed("system_summary #2", "sie_system_summary")
print("cpu", summary["cpu"]["usage"], "cores", len(summary["cpu"]["cores"]),
      "mem", summary["memory"]["total"], summary["memory"]["available"], "io", summary["io"])

snap1 = timed("process_snapshot #1", "sie_process_snapshot")
time.sleep(1)
snap2 = timed("process_snapshot #2", "sie_process_snapshot")
procs = snap2["processes"]
print("count", len(procs), "interval", snap2["intervalMs"])
top = sorted(procs, key=lambda p: p["cpu"] or 0, reverse=True)[:5]
for p in top:
    print("  top cpu", p["pid"], p["name"], p["cpu"], p["user"], p["integrity"], p["path"])
self_pid = 4
me = next((p for p in procs if p["pid"] == self_pid), None)
print("system proc", me)
python = next((p for p in procs if p["name"] and "python" in p["name"].lower()), None)
print("python proc", python)
with_user = sum(1 for p in procs if p["user"])
with_path = sum(1 for p in procs if p["path"])
print(f"user resolved {with_user}/{len(procs)}, path resolved {with_path}/{len(procs)}")
elevated = sum(1 for p in procs if p["elevated"] is None)
print("elevated unknown", elevated)

if python:
    details = timed("process_details", "sie_process_details", python["pid"])
    print(json.dumps(details, ensure_ascii=False, indent=1)[:1500])
    threads = timed("process_threads", "sie_process_threads", python["pid"])
    print("threads", len(threads), threads[:2])
    modules = timed("process_modules", "sie_process_modules", python["pid"])
    print("modules", len(modules), modules[:2])

services = timed("service_snapshot", "sie_service_snapshot")
svc = services["services"]
print("services", len(svc), "with startType", sum(1 for s in svc if s["startType"] is not None))
timed("service_snapshot #2", "sie_service_snapshot")
running = next((s for s in svc if s["state"] == 4), None)
print("running", running)
if running:
    detail = timed("service_details", "sie_service_details", running["name"])
    print(json.dumps(detail, ensure_ascii=False, indent=1)[:900])

net = timed("network_snapshot", "sie_network_snapshot")
conns = net["connections"]
print("connections", len(conns), conns[:2])

print("service_control(missing) ->", dll.sie_service_control("definitely-not-a-service", 0),
      "| priority(invalid) ->", dll.sie_process_set_priority(4, 99),
      "| terminate(pid 0) ->", dll.sie_process_terminate(0, 0),
      "| close(udp) ->", dll.sie_network_close("udp", "0.0.0.0", 123, None, 0))
msg = call("sie_status_message", 5)
print("status 5 ->", msg)
