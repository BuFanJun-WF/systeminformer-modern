"""Crash probe: calls an engine function in a loop and reports any access violation
with the faulting module, offset and a module-relative stack, resolved through
the link map. Development helper for engine bugs.

Usage: python -I scripts/engine-crash-probe.py <si_engine.dll> <map file> <command> [rounds] [sleep]
"""
import bisect
import ctypes
import sys
import time
from ctypes import wintypes

dll_path, map_path, command = sys.argv[1], sys.argv[2], sys.argv[3]
rounds = int(sys.argv[4]) if len(sys.argv) > 4 else 20
pause = float(sys.argv[5]) if len(sys.argv) > 5 else 0.5

kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)


class EXCEPTION_RECORD(ctypes.Structure):
    pass


EXCEPTION_RECORD._fields_ = [
    ("ExceptionCode", wintypes.DWORD), ("ExceptionFlags", wintypes.DWORD),
    ("ExceptionRecord", ctypes.c_void_p), ("ExceptionAddress", ctypes.c_void_p),
    ("NumberParameters", wintypes.DWORD), ("ExceptionInformation", ctypes.c_size_t * 15),
]


class EXCEPTION_POINTERS(ctypes.Structure):
    _fields_ = [("ExceptionRecord", ctypes.POINTER(EXCEPTION_RECORD)), ("ContextRecord", ctypes.c_void_p)]


HANDLER = ctypes.WINFUNCTYPE(wintypes.LONG, ctypes.POINTER(EXCEPTION_POINTERS))

# --- link map: rva -> (symbol, rva of next symbol) ---
symbols = []  # (rva, name)
preferred_base = None
with open(map_path, encoding="utf-8", errors="replace") as handle:
    lines = handle.read().splitlines()
for index, line in enumerate(lines):
    if line.startswith("Preferred load address is"):
        preferred_base = int(line.split()[-1], 16)
    parts = line.split()
    if len(parts) >= 4 and parts[1].startswith("0001:"):
        try:
            rva = int(parts[1][5:], 16)
        except ValueError:
            continue
        symbols.append((rva, parts[2] if not parts[2].startswith("f") or len(parts) > 3 else parts[3]))
symbols.sort()
rvas = [rva for rva, _ in symbols]
loaded_base = None
report = []


def resolve(address):
    module = ctypes.c_void_p()
    # GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT
    if not kernel32.GetModuleHandleExW(0x6, ctypes.c_void_p(address), ctypes.byref(module)):
        return f"?{address:#x}"
    name = ctypes.create_unicode_buffer(260)
    kernel32.GetModuleFileNameW(module, name, 260)
    base = module.value
    short = name.value.split("\\")[-1]
    rva = address - base
    if short.lower() == "si_engine.dll":
        index = bisect.bisect_right(rvas, rva) - 1
        symbol = symbols[index][1] if index >= 0 else "?"
        return f"si_engine!{symbol}+{rva - rvas[index]:#x}" if index >= 0 else f"si_engine+{rva:#x}"
    return f"{short}+{rva:#x}"


@HANDLER
def handler(pointers):
    record = pointers.contents.ExceptionRecord.contents
    code = record.ExceptionCode
    if code not in (0xC0000005, 0xC0000374, 0xC0000409, 0xC00000FD):
        return 0  # EXCEPTION_CONTINUE_SEARCH
    kind = {0: "read", 1: "write", 8: "execute"}.get(record.ExceptionInformation[0], "?")
    address = record.ExceptionInformation[1] if record.NumberParameters > 1 else 0
    report.append(f"exception {code:#x} ({kind} {address:#x}) at {resolve(record.ExceptionAddress)}")
    frames = (ctypes.c_void_p * 48)()
    count = kernel32.RtlCaptureStackBackTrace(0, 48, frames, None)
    for i in range(count):
        report.append(f"  #{i:02d} {resolve(frames[i])}")
    sys.stdout.write("\n".join(report) + "\n")
    sys.stdout.flush()
    kernel32.ExitProcess(3)
    return 1  # EXCEPTION_EXECUTE_HANDLER


kernel32.AddVectoredExceptionHandler(1, handler)
kernel32.GetModuleHandleExW.restype = wintypes.BOOL
kernel32.GetModuleHandleExW.argtypes = [wintypes.DWORD, ctypes.c_void_p, ctypes.POINTER(ctypes.c_void_p)]

dll = ctypes.CDLL(dll_path)
dll.sie_free.argtypes = [ctypes.c_void_p]
for name in ("sie_system_summary", "sie_process_snapshot", "sie_library_info"):
    getattr(dll, name).restype = ctypes.c_void_p


def call(name):
    pointer = getattr(dll, name)()
    if not pointer:
        return ""
    text = ctypes.string_at(pointer).decode("utf-8")
    dll.sie_free(pointer)
    return text


call("sie_library_info")
start = time.time()
for round_number in range(rounds):
    text = call(command)
    print(f"round {round_number}: {len(text)} bytes, {time.time() - start:.1f}s")
    sys.stdout.flush()
    time.sleep(pause)
print("survived")
