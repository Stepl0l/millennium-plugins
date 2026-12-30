-- Moves folders to the Recycle Bin. This is the only part of the plugin that changes files.
-- Windows deletes permanently when the bin is off or too small, so that is checked first.
local fs = require("fs")

local M = {}

-- Calls Windows directly. Returns nil if this copy of Lua cannot do that.
local function load_windows()
    local ok, ffi = pcall(require, "ffi")
    if not ok or ffi.os ~= "Windows" or not ffi.abi("64bit") then return nil end
    -- Fails harmlessly if the plugin was reloaded and these are already declared.
    pcall(ffi.cdef, [[
        typedef struct {
            void* window; unsigned int action; const wchar_t* from; const wchar_t* to;
            unsigned short flags; int aborted; void* mappings; const wchar_t* title;
        } LeftoverFileOperation;
        typedef struct { unsigned long size; int64_t bytes; int64_t items; } LeftoverBinInfo;
        int SHFileOperationW(LeftoverFileOperation* operation);
        long SHQueryRecycleBinW(const wchar_t* root, LeftoverBinInfo* info);
        int GetVolumeNameForVolumeMountPointW(const wchar_t* root, wchar_t* name, unsigned long length);
        int MultiByteToWideChar(unsigned int page, unsigned long flags, const char* text, int length, wchar_t* out, int size);
        long RegGetValueW(void* key, const wchar_t* path, const wchar_t* name, unsigned long flags, unsigned long* type, void* data, unsigned long* size);
    ]])
    -- Declared one by one: another part of Millennium may already have declared these.
    pcall(ffi.cdef, "void* CreateFileW(const wchar_t* path, unsigned long access, unsigned long share, void* security, unsigned long create, unsigned long flags, void* template_file);")
    pcall(ffi.cdef, "int CloseHandle(void* handle);")
    local shell, kernel, registry = ffi.load("shell32"), ffi.load("kernel32"), ffi.load("advapi32")
    local UTF8, STRICT = 65001, 8
    local USER, MACHINE = ffi.cast("void*", 0x80000001), ffi.cast("void*", 0x80000002)

    -- Null-terminated. Embedded nulls are kept, which is how Windows separates several paths.
    local function wide(text)
        local count = kernel.MultiByteToWideChar(UTF8, STRICT, text, #text, nil, 0)
        assert(count > 0, "a path could not be converted")
        local out = ffi.new("wchar_t[?]", count + 1)
        kernel.MultiByteToWideChar(UTF8, STRICT, text, #text, out, count)
        return out
    end

    local function read_number(key, path, name)
        local value, size = ffi.new("unsigned long[1]"), ffi.new("unsigned long[1]", 4)
        local RRF_RT_REG_DWORD = 0x10
        if registry.RegGetValueW(key, wide(path), wide(name), RRF_RT_REG_DWORD, nil, value, size) ~= 0 then return nil end
        return tonumber(value[0])
    end

    local win = {}
    local EXPLORER = "Software\\Microsoft\\Windows\\CurrentVersion\\"

    -- The bin's size limit in bytes, or nil and why it cannot be used.
    function win.limit(root)
        for _, key in ipairs({ USER, MACHINE }) do
            if (read_number(key, EXPLORER .. "Policies\\Explorer", "NoRecycleFiles") or 0) ~= 0 then return nil, "bin-off" end
        end
        local name = ffi.new("wchar_t[64]")
        if kernel.GetVolumeNameForVolumeMountPointW(wide(root), name, 64) == 0 then return nil, "bin-unknown" end
        local text = {}
        for i = 0, 63 do
            if name[i] == 0 then break end
            text[#text + 1] = string.char(tonumber(name[i]) % 256)
        end
        local id = table.concat(text):match("{[%x%-]+}")
        if not id then return nil, "bin-unknown" end
        local path = EXPLORER .. "Explorer\\BitBucket\\Volume\\" .. id
        if (read_number(USER, path, "NukeOnDelete") or 0) ~= 0 then return nil, "bin-off" end
        local megabytes = read_number(USER, path, "MaxCapacity")
        if not megabytes then return nil, "bin-unknown" end
        return megabytes * 1024 * 1024
    end

    -- How much is in the bin now: bytes and items, or nil.
    function win.contents(root)
        local info = ffi.new("LeftoverBinInfo")
        info.size = ffi.sizeof(info)
        if shell.SHQueryRecycleBinW(wide(root), info) ~= 0 then return nil end
        return tonumber(info.bytes), tonumber(info.items)
    end

    -- What Steam itself records in the registry, such as Running for a game. Nil if there is no such value.
    function win.steam_number(path, name)
        return read_number(USER, "Software\\Valve\\Steam" .. path, name)
    end

    -- True if no program has this file open. Asks for the right to delete without sharing, then lets go. Changes nothing.
    function win.is_free(path)
        local DELETE_ACCESS, SHARE_NOTHING, OPEN_EXISTING, NOT_THROUGH_LINKS = 0x10000, 0, 3, 0x200000
        local handle = kernel.CreateFileW(wide((path:gsub("/", "\\"))), DELETE_ACCESS, SHARE_NOTHING, nil, OPEN_EXISTING, NOT_THROUGH_LINKS, nil)
        if handle == ffi.cast("void*", -1) then return false end
        kernel.CloseHandle(handle)
        return true
    end

    function win.recycle(paths)
        local DELETE = 3
        -- Allow undo, no prompts or error boxes, but warn before any permanent delete.
        local FLAGS = 0x40 + 0x10 + 0x4 + 0x400 + 0x4000
        local from = wide(table.concat(paths, "\0") .. "\0")
        local operation = ffi.new("LeftoverFileOperation")
        operation.action, operation.from, operation.flags = DELETE, from, FLAGS
        return shell.SHFileOperationW(operation) == 0 and operation.aborted == 0
    end

    return win
end

local windows
function M.windows()
    windows = windows or load_windows()
    return windows
end

local function exists(path)
    return fs.is_directory(path) or fs.file_size(path) ~= nil
end

M.exists = exists

-- Why the Recycle Bin of this path's drive would not keep this much, or nil and how many items it holds now.
function M.check(path, bytes, win)
    local root = path:sub(1, 3)
    local limit, problem = win.limit(root)
    if not limit then return problem end
    local used, items = win.contents(root)
    if not used then return "bin-unknown" end
    if bytes >= limit then return "too-big" end
    -- Windows makes room by permanently removing older items, so do not let that happen either.
    if used + bytes >= limit then return "bin-full" end
    return nil, items
end

-- Returns "ok" once Windows confirms everything is in the bin, or a short code saying why not.
function M.move(paths, bytes, win)
    win = win or M.windows()
    if not win then return "unsupported" end
    if #paths == 0 then return "missing" end

    local full = {}
    for i, path in ipairs(paths) do
        full[i] = path:gsub("/", "\\")
        if not full[i]:match("^%a:\\[^\\]") or full[i]:find("[%z*?]") or not exists(full[i]) then return "missing" end
    end

    local root = full[1]:sub(1, 3)
    local problem, items = M.check(root, bytes, win)
    if problem then return problem end

    local moved = win.recycle(full)
    for _, path in ipairs(full) do
        if exists(path) then return "in-use" end
    end
    local _, items_after = win.contents(root)
    if not moved or not items_after or items_after < items + #full then return "not-confirmed" end
    return "ok"
end

return M
