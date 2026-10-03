package main

import (
    "fmt"
    "os"
    "os/exec"
    "path/filepath"
    "syscall"
    "time"
)

const maxLogSize = 2 * 1024 * 1024

func main() {
    exe, err := os.Executable()
    if err != nil {
        return
    }
    base := filepath.Dir(exe)
    runtimePath := filepath.Join(base, "milabbr-runtime.exe")
    logsDir := filepath.Join(base, "logs")
    _ = os.MkdirAll(logsDir, 0755)

    logPath := filepath.Join(logsDir, "runtime.log")
    prevPath := filepath.Join(logsDir, "runtime-prev.log")
    if info, err := os.Stat(logPath); err == nil && info.Size() >= maxLogSize {
        _ = os.Remove(prevPath)
        _ = os.Rename(logPath, prevPath)
    }

    logFile, err := os.OpenFile(logPath, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0644)
    if err != nil {
        return
    }
    defer logFile.Close()

    if _, err := os.Stat(runtimePath); err != nil {
        fmt.Fprintf(logFile, "%s launcher: runtime missing: %v\n", time.Now().Format(time.RFC3339), err)
        return
    }

    cmd := exec.Command(runtimePath, os.Args[1:]...)
    cmd.Stdout = logFile
    cmd.Stderr = logFile
    cmd.SysProcAttr = &syscall.SysProcAttr{
        HideWindow:    true,
        CreationFlags: 0x08000000, // CREATE_NO_WINDOW
    }

    if err := cmd.Start(); err != nil {
        fmt.Fprintf(logFile, "%s launcher: start failed: %v\n", time.Now().Format(time.RFC3339), err)
        return
    }
    _ = cmd.Process.Release()
}
