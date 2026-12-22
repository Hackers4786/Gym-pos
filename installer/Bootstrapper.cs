using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Windows.Forms;

internal static class Bootstrapper
{
    private static void CopyResource(string name, string destination)
    {
        using (Stream source = Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
        {
            if (source == null) throw new InvalidOperationException("Installer resource is missing: " + name);
            using (FileStream target = File.Create(destination)) source.CopyTo(target);
        }
    }

    [STAThread]
    private static int Main()
    {
        string temporaryRoot = Path.Combine(Path.GetTempPath(), "PulseGymPOS-Setup-" + Guid.NewGuid().ToString("N"));
        try
        {
            Directory.CreateDirectory(temporaryRoot);
            CopyResource("GymPosPayload", Path.Combine(temporaryRoot, "gym-pos.zip"));
            CopyResource("GymPosInstallScript", Path.Combine(temporaryRoot, "install.ps1"));
            CopyResource("GymPosUninstallScript", Path.Combine(temporaryRoot, "uninstall.ps1"));

            string powershell = Path.Combine(Environment.SystemDirectory, "WindowsPowerShell", "v1.0", "powershell.exe");
            ProcessStartInfo start = new ProcessStartInfo();
            start.FileName = powershell;
            start.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File \"" + Path.Combine(temporaryRoot, "install.ps1") + "\"";
            start.UseShellExecute = false;
            start.CreateNoWindow = true;
            using (Process child = Process.Start(start)) child.WaitForExit();
            return 0;
        }
        catch (Exception error)
        {
            MessageBox.Show("Pulse Gym POS could not be installed.\r\n\r\n" + error.Message, "Pulse Gym POS Setup", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
        finally
        {
            try { if (Directory.Exists(temporaryRoot)) Directory.Delete(temporaryRoot, true); }
            catch { }
        }
    }
}
