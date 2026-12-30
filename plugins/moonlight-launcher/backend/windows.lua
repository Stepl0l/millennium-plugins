-- Starts one program directly through Windows, with no shell, console or script in between.
local ffi = require("ffi")

local M = {}

-- Fails harmlessly if the plugin was reloaded and these are already declared.
pcall(ffi.cdef, [[
    typedef struct {
        unsigned long size; wchar_t* reserved; wchar_t* desktop; wchar_t* title;
        unsigned long x, y, width, height, columns, rows, fill, flags;
        unsigned short show, reserved_size; void* reserved_bytes;
        void* input; void* output; void* errors; void* attributes;
    } MoonlightStartup;
    typedef struct { void* process; void* thread; unsigned long process_id, thread_id; } MoonlightProcess;
    typedef struct { unsigned long size; void* security; int inherit; } MoonlightSecurity;
    int CreateProcessW(const wchar_t* program, wchar_t* command, void* a, void* b, int inherit, unsigned long flags,
        void* environment, const wchar_t* folder, MoonlightStartup* startup, MoonlightProcess* process);
    int CreatePipe(void** reader, void** writer, MoonlightSecurity* security, unsigned long size);
    int SetHandleInformation(void* handle, unsigned long mask, unsigned long flags);
    int InitializeProcThreadAttributeList(void* list, unsigned long count, unsigned long flags, size_t* size);
    int UpdateProcThreadAttribute(void* list, unsigned long flags, size_t attribute, void* value, size_t size, void* previous, size_t* returned);
    void DeleteProcThreadAttributeList(void* list);
    int PeekNamedPipe(void* pipe, void* buffer, unsigned long size, unsigned long* read, unsigned long* available, unsigned long* left);
    int ReadFile(void* file, void* buffer, unsigned long size, unsigned long* read, void* overlapped);
    unsigned long WaitForSingleObject(void* handle, unsigned long milliseconds);
    int GetExitCodeProcess(void* process, unsigned long* code);
    int TerminateProcess(void* process, unsigned int code);
    int CloseHandle(void* handle);
    unsigned long GetLastError(void);
    unsigned long GetFileAttributesW(const wchar_t* path);
    int MultiByteToWideChar(unsigned int page, unsigned long flags, const char* text, int length, wchar_t* out, int size);
    int WideCharToMultiByte(unsigned int page, unsigned long flags, const wchar_t* text, int length, char* out, int size, const char* unknown, int* used);
]])

local kernel = ffi.load("kernel32")
local UTF8, ANSI, STRICT = 65001, 0, 8
local MAX_OUTPUT = 1024 * 1024

-- Returns the converted text and its length, or nil if it is not valid in that code page.
local function wide(text, page)
    if #text == 0 then return ffi.new("wchar_t[1]"), 0 end
    local flags = (page or UTF8) == UTF8 and STRICT or 0
    local count = kernel.MultiByteToWideChar(page or UTF8, flags, text, #text, nil, 0)
    if count <= 0 then return nil end
    local out = ffi.new("wchar_t[?]", count + 1)
    kernel.MultiByteToWideChar(page or UTF8, flags, text, #text, out, count)
    return out, count
end

function M.is_utf8(text)
    return wide(text) ~= nil
end

-- Moonlight writes names in the PC's own code page, not UTF-8.
function M.from_program_text(text)
    if text == "" or M.is_utf8(text) then return text end
    local out, count = wide(text, ANSI)
    if not out then return "" end
    local size = kernel.WideCharToMultiByte(UTF8, 0, out, count, nil, 0, nil, nil)
    local buffer = ffi.new("char[?]", size)
    kernel.WideCharToMultiByte(UTF8, 0, out, count, buffer, size, nil, nil)
    return ffi.string(buffer, size)
end

function M.is_file(path)
    local name = wide(path)
    local attributes = name and tonumber(kernel.GetFileAttributesW(name))
    local MISSING, FOLDER = 0xFFFFFFFF, 0x10
    return attributes ~= nil and attributes ~= MISSING and math.floor(attributes / FOLDER) % 2 == 0
end

-- Quotes one argument the way Windows programs take their command line apart again.
-- Quotes and control characters are refused, so an argument can never end early.
function M.quote(argument)
    if type(argument) ~= "string" or argument:find('[%c"]') or not M.is_utf8(argument) then error("bad-argument", 0) end
    local slashes = argument:match("\\*$")
    return '"' .. argument .. slashes .. '"'
end

local function close(handle)
    if handle ~= nil then kernel.CloseHandle(handle) end
end

-- Windows' own error number is only reliable straight after the failed call.
local function failed(what)
    error(string.format("%s (Windows error %d)", what, tonumber(kernel.GetLastError())), 0)
end

local Job = {}
Job.__index = Job

-- Starts `program` with these arguments. With `capture`, its text output can be read from the result.
function M.start(program, arguments, capture)
    local parts = { M.quote(program) }
    for i, argument in ipairs(arguments) do parts[i + 1] = M.quote(argument) end
    local command = assert(wide(table.concat(parts, " ")))
    local folder = assert(wide(program:match("^(.*)\\[^\\]*$") .. "\\"))

    local startup, process = ffi.new("MoonlightStartup"), ffi.new("MoonlightProcess")
    startup.size = ffi.sizeof(startup)
    local job = setmetatable({ pipes = {}, text = {}, size = 0 }, Job)
    local writers, list, handles = {}, nil, nil
    local NO_WINDOW, EXTENDED = 0x08000000, 0x00080000
    local flags = 0

    local function release()
        for _, writer in ipairs(writers) do close(writer) end
        if list then kernel.DeleteProcThreadAttributeList(list) end
    end

    local ok, problem = pcall(function()
        if not capture then return end
        local security = ffi.new("MoonlightSecurity")
        security.size, security.inherit = ffi.sizeof(security), 1
        for i = 1, 2 do
            local reader, writer = ffi.new("void*[1]"), ffi.new("void*[1]")
            if kernel.CreatePipe(reader, writer, security, 65536) == 0 then failed("Could not make a pipe") end
            job.pipes[i], writers[i], job.text[i] = reader[0], writer[0], {}
            if kernel.SetHandleInformation(reader[0], 1, 0) == 0 then failed("Could not set up a pipe") end
        end
        -- Share only these two handles with Moonlight, nothing else this program has open.
        local size = ffi.new("size_t[1]")
        kernel.InitializeProcThreadAttributeList(nil, 1, 0, size)
        local memory = ffi.new("uint64_t[?]", math.ceil(tonumber(size[0]) / 8))
        if kernel.InitializeProcThreadAttributeList(memory, 1, 0, size) == 0 then failed("Could not prepare Moonlight") end
        list = memory
        handles = ffi.new("void*[2]", writers[1], writers[2])
        local HANDLE_LIST = 0x20002
        if kernel.UpdateProcThreadAttribute(list, 0, HANDLE_LIST, handles, ffi.sizeof(handles), nil, nil) == 0 then
            failed("Could not prepare Moonlight")
        end
        startup.attributes, startup.output, startup.errors = list, writers[1], writers[2]
        startup.flags = 0x100
        flags = NO_WINDOW + EXTENDED
    end)
    if ok then
        ok, problem = pcall(function()
            -- Naming the program separately means Windows never searches for another one.
            if not capture then startup.size = startup.size - ffi.sizeof("void*") end
            local function create(extra)
                return kernel.CreateProcessW(wide(program), command, nil, nil, capture and 1 or 0, flags + extra, nil, folder, startup, process) ~= 0
            end
            -- Plugins run in a Windows job, which may close everything in it with Steam. A stream should outlive that if allowed.
            local LEAVE_JOB = 0x01000000
            if not (not capture and create(LEAVE_JOB)) and not create(0) then failed("Moonlight did not start") end
        end)
    end
    release()
    if not ok then
        for _, pipe in ipairs(job.pipes) do close(pipe) end
        error(problem, 0)
    end
    close(process.thread)
    job.process = process.process
    return job
end

-- Reads whatever is waiting, without ever blocking.
function Job:read()
    local available, count = ffi.new("unsigned long[1]"), ffi.new("unsigned long[1]")
    for i, pipe in ipairs(self.pipes) do
        while kernel.PeekNamedPipe(pipe, nil, 0, nil, available, nil) ~= 0 and available[0] > 0 do
            local buffer = ffi.new("char[?]", available[0])
            if kernel.ReadFile(pipe, buffer, available[0], count, nil) == 0 then break end
            self.size = self.size + tonumber(count[0])
            if self.size > MAX_OUTPUT then error("too-much-output", 0) end
            table.insert(self.text[i], ffi.string(buffer, count[0]))
        end
    end
end

-- The exit code once the program has closed, else nil.
function Job:exit_code()
    if kernel.WaitForSingleObject(self.process, 0) ~= 0 then return nil end
    local code = ffi.new("unsigned long[1]")
    kernel.GetExitCodeProcess(self.process, code)
    return tonumber(code[0])
end

-- What the program wrote: its normal output, then its error messages.
function Job:output()
    return table.concat(self.text[1]), table.concat(self.text[2])
end

function Job:stop()
    if self.process and not self:exit_code() then kernel.TerminateProcess(self.process, 1) end
end

function Job:close()
    for _, pipe in ipairs(self.pipes) do close(pipe) end
    close(self.process)
    self.pipes, self.process = {}, nil
end

return M
