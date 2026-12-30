-- Sets a game's level in Windows' volume mixer. It finds programs that are playing sound from the game's own
-- folder and changes only their level there, as the mixer itself does. The game is never touched.
local M = {}

local function load_windows()
    local ok, ffi = pcall(require, "ffi")
    if not ok or ffi.os ~= "Windows" or not ffi.abi("64bit") then return nil end
    -- Fails harmlessly if the plugin was reloaded and these are already declared.
    pcall(ffi.cdef, [[
        typedef struct { uint32_t a; uint16_t b, c; uint8_t d[8]; } ToolkitId;
        typedef struct { void** methods; } ToolkitObject;
        typedef long (*ToolkitQuery)(void*, const ToolkitId*, void**);
        typedef unsigned long (*ToolkitRelease)(void*);
        typedef long (*ToolkitEndpoints)(void*, int, unsigned long, void**);
        typedef long (*ToolkitCount)(void*, int*);
        typedef long (*ToolkitItem)(void*, int, void**);
        typedef long (*ToolkitActivate)(void*, const ToolkitId*, unsigned long, void*, void**);
        typedef long (*ToolkitGet)(void*, void**);
        typedef long (*ToolkitText)(void*, wchar_t**);
        typedef long (*ToolkitNumber)(void*, unsigned long*);
        typedef long (*ToolkitSetLevel)(void*, float, const ToolkitId*);
        long CoInitializeEx(void* reserved, unsigned long mode);
        long CoCreateInstance(const ToolkitId* class, void* outer, unsigned long context, const ToolkitId* id, void** out);
        void CoTaskMemFree(void* memory);
        void* OpenProcess(unsigned long access, int inherit, unsigned long id);
        int CloseHandle(void* handle);
        int QueryFullProcessImageNameW(void* process, unsigned long flags, wchar_t* path, unsigned long* size);
        int WideCharToMultiByte(unsigned int page, unsigned long flags, const wchar_t* text, int length, char* out, int size, const char* missing, int* used);
    ]])
    local kernel, ole = ffi.load("kernel32"), ffi.load("ole32")
    local function id(a, b, c, ...) return ffi.new("ToolkitId", { a, b, c, { ... } }) end
    local ENUMERATOR = id(0xBCDE0395, 0xE52F, 0x467C, 0x8E, 0x3D, 0xC4, 0x57, 0x92, 0x91, 0x69, 0x2E)
    local DEVICES = id(0xA95664D2, 0x9614, 0x4F35, 0xA7, 0x46, 0xDE, 0x8D, 0xB6, 0x36, 0x17, 0xE6)
    local SESSIONS = id(0x77AA99A0, 0x1BD6, 0x484F, 0x8B, 0xC7, 0x2C, 0x65, 0x4C, 0x9A, 0x9B, 0x6F)
    local CONTROL = id(0xBFB7FF88, 0x7239, 0x4FC9, 0x8F, 0xA2, 0x07, 0xC9, 0x50, 0xBE, 0x9C, 0x6D)
    local LEVEL = id(0x87CE5498, 0x68D6, 0x44E5, 0x92, 0x15, 0x6D, 0xA4, 0x7E, 0xF8, 0x83, 0xD8)
    local ALL_CONTEXTS, OUTPUT, ACTIVE, LIMITED_INFORMATION, UTF8 = 23, 0, 1, 0x1000, 65001

    local function call(object, index, kind, ...)
        return ffi.cast(kind, ffi.cast("ToolkitObject*", object).methods[index])(object, ...)
    end
    local function release(object) call(object, 2, "ToolkitRelease") end
    -- Runs `work` with the object a call hands back, then lets go of it. Does nothing if the call failed.
    local function with(work, object, index, kind, ...)
        local out = ffi.new("void*[1]")
        local arguments, count = { ... }, select("#", ...) + 1
        arguments[count] = out
        if call(object, index, kind, unpack(arguments, 1, count)) ~= 0 or out[0] == nil then return end
        local fine, problem = pcall(work, out[0])
        release(out[0])
        if not fine then error(problem, 0) end
    end
    local function narrow(text)
        local size = kernel.WideCharToMultiByte(UTF8, 0, text, -1, nil, 0, nil, nil)
        if size <= 1 then return "" end
        local out = ffi.new("char[?]", size)
        kernel.WideCharToMultiByte(UTF8, 0, text, -1, out, size, nil, nil)
        return ffi.string(out)
    end

    local function program(process)
        -- Only asks for the program's path. Windows allows this even for protected games.
        local handle = kernel.OpenProcess(LIMITED_INFORMATION, 0, process)
        if handle == nil then return nil end
        local path, size = ffi.new("wchar_t[1024]"), ffi.new("unsigned long[1]", 1024)
        local ok = kernel.QueryFullProcessImageNameW(handle, 0, path, size)
        kernel.CloseHandle(handle)
        return ok ~= 0 and narrow(path) or nil
    end

    local win = {}

    -- Calls visit(program path, session name, get, set) for everything in the mixer.
    function win.each(visit)
        ole.CoInitializeEx(nil, 0)
        local out = ffi.new("void*[1]")
        if ole.CoCreateInstance(ENUMERATOR, nil, ALL_CONTEXTS, DEVICES, out) ~= 0 then error("no-audio", 0) end
        local enumerator = out[0]
        local function session(control)
            with(function(details)
                local process, text = ffi.new("unsigned long[1]"), ffi.new("wchar_t*[1]")
                -- Not 0 for sounds shared by several programs, so skip those.
                if call(details, 14, "ToolkitNumber", process) ~= 0 or process[0] == 0 then return end
                local path = program(process[0])
                if not path or call(details, 13, "ToolkitText", text) ~= 0 then return end
                local name = narrow(text[0])
                ole.CoTaskMemFree(text[0])
                with(function(level)
                    visit(path, name, function()
                        local value = ffi.new("float[1]")
                        return call(level, 4, "long (*)(void*, float*)", value) == 0 and tonumber(value[0]) or nil
                    end, function(value) return call(level, 3, "ToolkitSetLevel", value, nil) == 0 end)
                end, control, 0, "ToolkitQuery", LEVEL)
            end, control, 0, "ToolkitQuery", CONTROL)
        end
        local fine, problem = pcall(with, function(devices)
            local count = ffi.new("int[1]")
            if call(devices, 3, "ToolkitCount", count) ~= 0 then return end
            for i = 0, count[0] - 1 do
                with(function(device)
                    with(function(manager)
                        with(function(list)
                            local sessions = ffi.new("int[1]")
                            if call(list, 3, "ToolkitCount", sessions) ~= 0 then return end
                            for j = 0, sessions[0] - 1 do with(session, list, 4, "ToolkitItem", j) end
                        end, manager, 5, "ToolkitGet")
                    end, device, 3, "ToolkitActivate", SESSIONS, ALL_CONTEXTS, nil)
                end, devices, 4, "ToolkitItem", i)
            end
        end, enumerator, 3, "ToolkitEndpoints", OUTPUT, ACTIVE)
        release(enumerator)
        if not fine then error(problem, 0) end
    end

    return win
end

local windows
local done = {}

-- Calls visit(name, get, set) for every sound made by a program inside `folder`.
local function each_in(folder, visit)
    windows = windows or (M.windows or load_windows)()
    if not windows then error("unsupported", 0) end
    folder = folder:gsub("/", "\\"):gsub("\\+$", ""):lower() .. "\\"
    windows.each(function(path, name, get, set)
        if path:lower():sub(1, #folder) == folder then visit(name, get, set) end
    end)
end

-- The current levels (0 to 1) of programs inside `folder`, as a list of { name, level }.
function M.levels(folder)
    local list = {}
    each_in(folder, function(name, get)
        local level = get()
        if level then list[#list + 1] = { name = name, level = level } end
    end)
    return list
end

-- Sets programs inside `folder` to `level` (0 to 1). Each sound is set once, so later changes in the mixer stay,
-- unless `again` is true. Returns how many were set.
function M.set(folder, level, again)
    local changed = 0
    each_in(folder, function(name, get, set)
        if done[name] and not again then return end
        local now = get()
        if now and (math.abs(now - level) < 0.005 or set(level)) then
            done[name] = true
            changed = changed + 1
        end
    end)
    return changed
end

return M
