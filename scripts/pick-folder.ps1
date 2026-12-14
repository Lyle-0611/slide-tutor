param(
    [string]$InitialDirectory = ""
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.Application]::EnableVisualStyles()

$nativePickerSource = @'
using System;
using System.Runtime.InteropServices;

public static class ModernFolderPicker
{
    [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = true)]
    private static extern int SHCreateItemFromParsingName(
        [MarshalAs(UnmanagedType.LPWStr)] string pszPath,
        IntPtr pbc,
        [MarshalAs(UnmanagedType.LPStruct)] Guid riid,
        out IShellItem ppv);

    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();

    [ComImport]
    [Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")]
    private class FileOpenDialogRCW { }

    [ComImport]
    [Guid("42F85136-DB7E-439C-85F1-E4075D135FC8")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IFileOpenDialog
    {
        [PreserveSig] int Show(IntPtr hwndOwner);
        void SetFileTypes(uint cFileTypes, IntPtr rgFilterSpec);
        void SetFileTypeIndex(uint iFileType);
        void GetFileTypeIndex(out uint piFileType);
        void Advise(IntPtr pfde, out uint pdwCookie);
        void Unadvise(uint dwCookie);
        void SetOptions(uint fos);
        void GetOptions(out uint pfos);
        void SetDefaultFolder(IShellItem psi);
        void SetFolder(IShellItem psi);
        void GetFolder(out IShellItem ppsi);
        void GetCurrentSelection(out IShellItem ppsi);
        void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string pszName);
        void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string pszName);
        void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string pszTitle);
        void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string pszText);
        void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string pszLabel);
        void GetResult(out IShellItem ppsi);
        void AddPlace(IShellItem psi, int fdap);
        void SetDefaultExtension([MarshalAs(UnmanagedType.LPWStr)] string pszDefaultExtension);
        void Close(int hr);
        void SetClientGuid(ref Guid guid);
        void ClearClientData();
        void SetFilter(IntPtr pFilter);
        void GetResults(out IntPtr ppenum);
        void GetSelectedItems(out IntPtr ppsai);
    }

    [ComImport]
    [Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IShellItem
    {
        void BindToHandler(IntPtr pbc, ref Guid bhid, ref Guid riid, out IntPtr ppv);
        void GetParent(out IShellItem ppsi);
        void GetDisplayName(uint sigdnName, [MarshalAs(UnmanagedType.LPWStr)] out string ppszName);
        void GetAttributes(uint sfgaoMask, out uint psfgaoAttribs);
        void Compare(IShellItem psi, uint hint, out int piOrder);
    }

    private const uint FOS_PICKFOLDERS = 0x00000020;
    private const uint FOS_FORCEFILESYSTEM = 0x00000040;
    private const uint FOS_PATHMUSTEXIST = 0x00000800;
    private const uint SIGDN_FILESYSPATH = 0x80058000;
    private const int ERROR_CANCELLED = unchecked((int)0x800704C7);

    public static string Pick(IntPtr ownerHwnd, string title, string initialDir)
    {
        var dialog = (IFileOpenDialog)new FileOpenDialogRCW();
        try
        {
            uint options;
            dialog.GetOptions(out options);
            dialog.SetOptions(options | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST);
            dialog.SetTitle(title);

            if (!string.IsNullOrWhiteSpace(initialDir) && System.IO.Directory.Exists(initialDir))
            {
                IShellItem folderItem;
                Guid shellItemGuid = typeof(IShellItem).GUID;
                if (SHCreateItemFromParsingName(initialDir, IntPtr.Zero, shellItemGuid, out folderItem) == 0 && folderItem != null)
                {
                    dialog.SetFolder(folderItem);
                    Marshal.ReleaseComObject(folderItem);
                }
            }

            IntPtr hwnd = ownerHwnd != IntPtr.Zero ? ownerHwnd : GetForegroundWindow();
            int hr = dialog.Show(hwnd);
            if (hr == ERROR_CANCELLED) return null;
            if (hr != 0) Marshal.ThrowExceptionForHR(hr);

            IShellItem resultItem;
            dialog.GetResult(out resultItem);
            if (resultItem == null) return null;
            try
            {
                string path;
                resultItem.GetDisplayName(SIGDN_FILESYSPATH, out path);
                return path;
            }
            finally
            {
                Marshal.ReleaseComObject(resultItem);
            }
        }
        finally
        {
            Marshal.ReleaseComObject(dialog);
        }
    }
}
'@

$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true
$owner.StartPosition = [System.Windows.Forms.FormStartPosition]::CenterScreen
$owner.Width = 1
$owner.Height = 1
$owner.ShowInTaskbar = $false
$owner.Opacity = 0

try {
    $owner.Show()
    $owner.Activate()

    $selected = $null
    try {
        Add-Type -TypeDefinition $nativePickerSource -Language CSharp
        $selected = [ModernFolderPicker]::Pick(
            $owner.Handle,
            "选择包含英文课件 (.pptx / .ppt / .pdf) 的课程文件夹",
            $InitialDirectory
        )
    } catch {
        # Fallback to classic .NET 4.8 FolderBrowserDialog (no .NET Core-only properties)
        $fallback = New-Object System.Windows.Forms.FolderBrowserDialog
        $fallback.Description = "选择包含英文课件 (.pptx / .ppt / .pdf) 的课程文件夹"
        $fallback.ShowNewFolderButton = $false
        if ($InitialDirectory -and (Test-Path -LiteralPath $InitialDirectory)) {
            $fallback.SelectedPath = $InitialDirectory
        }
        try {
            if ($fallback.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) {
                $selected = $fallback.SelectedPath
            }
        } finally {
            $fallback.Dispose()
        }
    }

    if ($selected) {
        $payload = @{ ok = $true; cancelled = $false; folderPath = $selected } | ConvertTo-Json -Compress
        [Console]::Out.WriteLine($payload)
    } else {
        $payload = @{ ok = $true; cancelled = $true; folderPath = "" } | ConvertTo-Json -Compress
        [Console]::Out.WriteLine($payload)
    }
} finally {
    $owner.Close()
    $owner.Dispose()
}
