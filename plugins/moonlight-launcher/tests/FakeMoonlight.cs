// A harmless stand-in for Moonlight.exe. It writes down how it was started and answers like the real one
// (app/cli/listapps.cpp), as told by "mode.txt" beside it. It opens no windows and uses no network.
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

static class FakeMoonlight {
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern IntPtr CommandLineToArgvW(string line, out int count);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr GetCommandLineW();
    [DllImport("kernel32.dll")] static extern IntPtr GetConsoleWindow();

    static void Write(Stream stream, string text, Encoding encoding) {
        byte[] bytes = encoding.GetBytes(text);
        stream.Write(bytes, 0, bytes.Length);
        stream.Flush();
    }

    static int Main() {
        string line = Marshal.PtrToStringUni(GetCommandLineW());
        int count;
        IntPtr list = CommandLineToArgvW(line, out count); // How Qt reads its arguments on Windows.
        string folder = AppDomain.CurrentDomain.BaseDirectory;
        StringBuilder log = new StringBuilder("START\n");
        for (int i = 1; i < count; i++) log.Append("ARG " + Marshal.PtrToStringUni(Marshal.ReadIntPtr(list, i * IntPtr.Size)) + "\n");
        log.Append("CONSOLE " + (GetConsoleWindow() != IntPtr.Zero) + "\nFOLDER " + Environment.CurrentDirectory + "\n");
        File.AppendAllText(Path.Combine(folder, "calls.txt"), log.ToString(), new UTF8Encoding(false));

        string mode = File.Exists(Path.Combine(folder, "mode.txt")) ? File.ReadAllText(Path.Combine(folder, "mode.txt")).Trim() : "ok";
        string action = count > 1 ? Marshal.PtrToStringUni(Marshal.ReadIntPtr(list, IntPtr.Size)) : "";
        if (action != "list") {
            Thread.Sleep(mode == "stay" ? 4000 : 200);
            return mode == "crash" ? 3 : 0;
        }
        Stream output = Console.OpenStandardOutput(), errors = Console.OpenStandardError();
        Encoding ansi = Encoding.Default;
        Thread.Sleep(mode == "slow" ? 3000 : 150);
        switch (mode) {
            case "unreachable": Write(errors, "00:00:01 - Qt Info: noise\r\nFailed to connect to X\r\n", ansi); return -1;
            case "unpaired": Write(errors, "Computer X has not been paired. Please open Moonlight to pair before retrieving games list.\r\n", ansi); return -1;
            case "unpaired-translated": Write(errors, "Der Computer X wurde nicht gekoppelt.\r\n", ansi); return -1;
            case "old": Write(errors, "Invalid action\r\n\r\nUsage: ...\r\n", ansi); return 1;
            case "error": Write(errors, "Certificate verification failed\r\n", ansi); return 1;
            case "flood": for (int i = 0; i < 3000; i++) Write(output, new string('x', 1000) + "\r\n", ansi); return 0;
            case "big": for (int i = 0; i < 5000; i++) Write(output, "Game number " + i + " with a longer name to fill the pipe\r\n", ansi); return 0;
            case "empty": return 0;
        }
        Write(output, File.ReadAllText(Path.Combine(folder, "apps.txt"), Encoding.UTF8).Replace("\n", "\r\n"), ansi);
        return 0;
    }
}
