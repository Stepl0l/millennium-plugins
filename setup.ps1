# Puts a Steam setup back after reinstalling Windows, or backs one up before that.
# It asks before each part, never deletes anything, and keeps a copy of any file it changes.
#
#   irm https://raw.githubusercontent.com/Stepl0l/millennium-plugins/main/setup.ps1 | iex
#
# Or double-click Setup.cmd in a downloaded copy of this repo. No administrator rights needed.
# The options are for testing and for skipping the menu.
param(
    [string]$Do = '',          # SetUp or BackUp
    [string]$Steam = '',       # Steam's folder
    [string]$Documents = '',
    [string]$Backup = '',      # The backup folder
    [switch]$Yes,              # Say yes to every question
    [switch]$NoPrograms        # Do not install or start programs
)

& {
    $ErrorActionPreference = 'Stop'
    $ProgressPreference = 'SilentlyContinue'
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

    $repoZip = 'https://github.com/Stepl0l/millennium-plugins/archive/refs/heads/main.zip'
    $volumeMod = 'https://raw.githubusercontent.com/Stepl0l/BringBackWin7Volume/main/install.ps1'
    $millennium = 'https://github.com/SteamClientHomebrew/Installer/releases/latest/download/MillenniumInstaller-Windows.exe'
    $backupName = 'Steam setup backup'
    $ownData = 'Game Toolkit Backups', 'Steam Playtime History'
    $notUsual = 'local.moonlight-launcher.star'    # Needs a second PC; see its setup guide.
    if (-not $Documents) { $Documents = [Environment]::GetFolderPath('MyDocuments') }
    $problems = New-Object Collections.Generic.List[string]

    function Say($text) { Write-Host $text }
    function Heading($text) { Write-Host ''; Write-Host $text -ForegroundColor Cyan }
    function Good($text) { Write-Host "  $text" -ForegroundColor Green }
    function Bad($text) { Write-Host "  $text" -ForegroundColor Yellow; $problems.Add($text) }
    function Ask($question) {
        if ($Yes) { return $true }
        return (Read-Host "$question (y/n)") -match '^\s*y'
    }

    function Find-Steam {
        if ($Steam) { return $Steam }
        $path = (Get-ItemProperty 'HKCU:\Software\Valve\Steam' -ErrorAction SilentlyContinue).SteamPath
        if ($path -and (Test-Path -LiteralPath (Join-Path $path 'steam.exe'))) { return $path.Replace('/', '\') }
        $usual = Join-Path ${env:ProgramFiles(x86)} 'Steam'
        if (Test-Path -LiteralPath (Join-Path $usual 'steam.exe')) { return $usual }
    }

    function Choose-Folder($text, $start) {
        Add-Type -AssemblyName System.Windows.Forms
        $window = New-Object Windows.Forms.FolderBrowserDialog
        $window.Description = $text
        $window.SelectedPath = $start
        $owner = New-Object Windows.Forms.Form -Property @{ TopMost = $true }
        try { if ($window.ShowDialog($owner) -eq 'OK') { return $window.SelectedPath } } finally { $owner.Dispose(); $window.Dispose() }
    }

    # Copies what is inside a folder. Files that differ are first kept beside the new one, if asked.
    function Copy-Tree($from, $to, [switch]$OnlyMissing, [switch]$KeepOld) {
        $from = (Get-Item -LiteralPath $from -Force).FullName.TrimEnd('\')
        $count = 0
        foreach ($file in Get-ChildItem -LiteralPath $from -Recurse -File -Force) {
            $target = Join-Path $to $file.FullName.Substring($from.Length + 1)
            if (Test-Path -LiteralPath $target) {
                if ($OnlyMissing) { continue }
                if ((Get-FileHash -LiteralPath $target).Hash -eq (Get-FileHash -LiteralPath $file.FullName).Hash) { continue }
                if ($KeepOld) { Copy-Item -LiteralPath $target "$target.before-setup" -Force }
            }
            [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($target))
            Copy-Item -LiteralPath $file.FullName $target -Force
            $count++
        }
        return $count
    }

    function Close-Steam($folder) {
        if ($NoPrograms) { return $true }
        if (-not (Get-Process steam -ErrorAction SilentlyContinue)) { return $true }
        if (-not (Ask 'Steam has to be closed for this. Close it now?')) { return $false }
        Start-Process -FilePath (Join-Path $folder 'steam.exe') -ArgumentList '-shutdown'
        for ($i = 0; $i -lt 60; $i++) {
            if (-not (Get-Process steam -ErrorAction SilentlyContinue)) { Start-Sleep 2; return $true }
            Start-Sleep 1
        }
        return $false
    }

    function Back-Up {
        $folder = Find-Steam
        $to = $Backup
        if (-not $to) {
            Say 'Choose where the backup goes. Pick another drive, a USB stick or a cloud folder: this drive will be wiped.'
            $place = Choose-Folder 'Where should the backup go? Not on the drive you will wipe.' ''
            if (-not $place) { Say 'Nothing was backed up.'; return }
            $to = Join-Path $place $backupName
        }
        if ([IO.Path]::GetPathRoot([IO.Path]::GetFullPath($to)) -eq "$env:SystemDrive\" -and -not $Yes) {
            Write-Host "That is on $env:SystemDrive, the drive Windows is on. A cloud folder is fine once it has finished uploading." -ForegroundColor Yellow
            if (-not (Ask 'Use it anyway?')) { Say 'Nothing was backed up.'; return }
        }
        Heading 'Your saves and play time'
        foreach ($name in $ownData) {
            $from = Join-Path $Documents $name
            if (Test-Path -LiteralPath $from) { [void](Copy-Tree $from (Join-Path $to "Documents\$name")); Good $name }
            else { Say "  $name was not found, so there is nothing to copy" }
        }
        Heading 'Plugins, themes and Millennium settings'
        $inner = if ($folder) { Join-Path $folder 'millennium' }
        if ($inner -and (Test-Path -LiteralPath $inner)) {
            foreach ($name in 'plugins', 'themes', 'config') {
                $from = Join-Path $inner $name
                if (Test-Path -LiteralPath $from) { [void](Copy-Tree $from (Join-Path $to "millennium\$name")); Good $name }
            }
        } else { Bad 'Millennium was not found, so its plugins and themes were not copied' }
        Heading 'Done'
        Say "Backed up to: $to"
        Say 'If you chose another folder for save backups in Game Toolkit, copy that one yourself.'
        Say 'Games are not included. Steam can download them again.'
    }

    function Get-Files {
        # A downloaded copy of the repo has everything beside this script.
        if ($PSScriptRoot -and (Test-Path -LiteralPath (Join-Path $PSScriptRoot 'install'))) { return $PSScriptRoot }
        $temp = Join-Path ([IO.Path]::GetTempPath()) ('steam-setup-' + [Guid]::NewGuid().ToString('N').Substring(0, 8))
        [void][IO.Directory]::CreateDirectory($temp)
        Invoke-WebRequest $repoZip -OutFile "$temp\plugins.zip" -UseBasicParsing
        Expand-Archive -LiteralPath "$temp\plugins.zip" -DestinationPath $temp
        return (Get-ChildItem -LiteralPath $temp -Directory | Select-Object -First 1).FullName
    }

    function Install-Steam {
        $folder = Find-Steam
        if ($folder -or $NoPrograms) { return $folder }
        if (-not (Ask 'Steam is not installed. Install it now?')) { return }
        if (Get-Command winget -ErrorAction SilentlyContinue) { winget install --id Valve.Steam --exact --source winget | Out-Host }
        $folder = Find-Steam
        if (-not $folder) {
            Start-Process 'https://store.steampowered.com/about/'
            [void](Read-Host 'Install Steam from the page that just opened, then press Enter here')
            $folder = Find-Steam
        }
        return $folder
    }

    function Install-Millennium($folder) {
        if ((Test-Path -LiteralPath (Join-Path $folder 'millennium')) -or $NoPrograms) { return }
        if (-not (Ask 'Millennium is not installed. Download its installer from the Millennium team and open it?')) { return }
        $file = Join-Path ([IO.Path]::GetTempPath()) 'MillenniumInstaller-Windows.exe'
        Invoke-WebRequest $millennium -OutFile $file -UseBasicParsing
        $signature = Get-AuthenticodeSignature -LiteralPath $file
        if ($signature.Status -eq 'Valid') { Good "Signed by $($signature.SignerCertificate.GetNameInfo('SimpleName', $false))" }
        elseif ($Yes -or -not (Ask 'Windows could not confirm who made this installer. Open it anyway?')) { Bad 'Millennium was not installed. Get it from https://steambrew.app'; return }
        Say '  Follow the steps in the Millennium window.'
        Start-Process -FilePath $file -Wait
        [void](Read-Host '  When it is finished, open Steam, sign in, wait until it has loaded, then press Enter here')
    }

    function Set-Up {
        $from = $Backup
        if (-not $from -and -not $Yes -and (Ask "Do you have a '$backupName' folder from before?")) {
            $from = Choose-Folder "Choose your '$backupName' folder" ''
            if ($from -and -not (Test-Path -LiteralPath (Join-Path $from 'millennium')) -and (Test-Path -LiteralPath (Join-Path $from $backupName))) { $from = Join-Path $from $backupName }
        }
        if ($from -and -not ((Test-Path -LiteralPath (Join-Path $from 'millennium')) -or (Test-Path -LiteralPath (Join-Path $from 'Documents')))) {
            Bad "There is no backup in $from, so nothing is restored"
            $from = ''
        }

        Heading '1. Saves and play time'
        if ($from) {
            foreach ($name in $ownData) {
                $old = Join-Path $from "Documents\$name"
                if (Test-Path -LiteralPath $old) { $n = Copy-Tree $old (Join-Path $Documents $name) -OnlyMissing; Good "${name}: $n files put back" }
            }
        } else { Say '  No backup, so there is nothing to put back.' }

        Heading '2. Steam and Millennium'
        $folder = Install-Steam
        if (-not $folder) { Bad 'Steam was not found, so plugins were not installed'; return }
        Install-Millennium $folder
        $inner = Join-Path $folder 'millennium'
        if (-not (Test-Path -LiteralPath $inner)) { Bad 'Millennium was not found, so plugins were not installed. Run this again after installing it'; return }
        Good 'Both are there'

        Heading '3. Plugins and red name'
        if (-not (Close-Steam $folder)) { Bad 'Steam is still open, so plugins were not installed. Choose Steam > Exit and run this again'; return }
        if ($from -and (Test-Path -LiteralPath (Join-Path $from 'millennium'))) {
            # Before the plugins from this repo, so those end up as the newer ones.
            foreach ($name in 'plugins', 'themes') {
                $old = Join-Path $from "millennium\$name"
                if (Test-Path -LiteralPath $old) { [void](Copy-Tree $old (Join-Path $inner $name) -OnlyMissing); Good "Your $name are back" }
            }
            $old = Join-Path $from 'millennium\config'
            if ((Test-Path -LiteralPath $old) -and (Ask 'Put back your Millennium settings, such as your theme and which plugins are on?')) {
                [void](Copy-Tree $old (Join-Path $inner 'config') -KeepOld)
                Good 'Your settings are back'
            }
        }
        $files = Get-Files
        foreach ($star in Get-ChildItem -LiteralPath (Join-Path $files 'install') -Filter '*.star') {
            if ($star.Name -in $notUsual) { continue }
            [void][IO.Directory]::CreateDirectory((Join-Path $inner 'plugins'))
            Copy-Item -LiteralPath $star.FullName (Join-Path $inner "plugins\$($star.Name)") -Force
            Good $star.BaseName.Replace('local.', '').Replace('-', ' ')
        }
        [void](Copy-Tree (Join-Path $files 'install\recent-chats') (Join-Path $inner 'plugins\recent-chats'))
        Good 'recent chats, faster copy'
        $css = Join-Path $inner 'config\quick.css'
        $now = if (Test-Path -LiteralPath $css) { [IO.File]::ReadAllText($css) } else { '' }
        if (-not $now.Contains('--my-name-color')) {
            [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($css))
            if ($now) { Copy-Item -LiteralPath $css "$css.before-setup" -Force }
            [IO.File]::WriteAllText($css, $now.TrimEnd() + "`r`n`r`n" + [IO.File]::ReadAllText((Join-Path $files 'quick-css\red-name.css')))
        }
        Good 'red name'

        Heading '4. Windows 7 volume mixer'
        if ($NoPrograms) { Say '  Skipped.' }
        elseif (Get-ScheduledTask -TaskName 'Speaker opens volume mixer' -ErrorAction SilentlyContinue) { Good 'Already installed' }
        elseif (Ask 'Open the classic volume mixer when you left-click the speaker?') {
            # In a process of its own, so a problem there cannot stop this one.
            $script = Join-Path ([IO.Path]::GetTempPath()) 'install-volume-mixer.ps1'
            Invoke-WebRequest $volumeMod -OutFile $script -UseBasicParsing
            powershell -NoProfile -ExecutionPolicy Bypass -File $script | Out-Host
            if ($LASTEXITCODE) { Bad 'The volume mixer was not installed' }
        }

        Heading 'Done'
        if ($problems.Count) { Say 'These need another look:'; $problems | ForEach-Object { Say "  - $_" } }
        Say 'Open Steam, then turn on any plugin that is still off in Millennium''s plugin list.'
    }

    try {
        if (-not $Do) {
            Say ''
            Say 'Steam setup'
            Say '  1  Set up this PC'
            Say '  2  Back up first, before wiping Windows'
            $Do = @{ '1' = 'SetUp'; '2' = 'BackUp' }[(Read-Host 'Type 1 or 2').Trim()]
        }
        if ($Do -eq 'SetUp') { Set-Up } elseif ($Do -eq 'BackUp') { Back-Up } else { Say 'Nothing was changed.' }
    } catch {
        Write-Host ''
        Write-Host "It stopped: $($_.Exception.Message)" -ForegroundColor Red
        Say 'It is safe to run again.'
    }
}
