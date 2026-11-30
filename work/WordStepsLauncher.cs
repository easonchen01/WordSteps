using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("词间")]
[assembly: AssemblyProduct("WordSteps")]
[assembly: AssemblyDescription("词间英语词汇学习软件")]
[assembly: AssemblyVersion("1.0.1.0")]

static class Launcher
{
    internal const string Address = "http://127.0.0.1:8766/";
    internal static readonly string Home = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "WordSteps");

    [STAThread]
    static void Main(string[] args)
    {
        if (args.Length == 2 && args[0] == "--extract")
        {
            Install(args[1]);
            return;
        }
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        bool first;
        using (var instance = new Mutex(true, @"Local\WordSteps-Launcher", out first))
        {
            try
            {
                if (first) Application.Run(new LauncherWindow());
                else OpenBrowser();
            }
            catch (Exception error)
            {
                MessageBox.Show(error.Message, "词间", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }
    }

    internal static void OpenBrowser()
    {
        Process.Start(new ProcessStartInfo(Address) { UseShellExecute = true });
    }

    internal static string Install(string destination)
    {
        var assembly = Assembly.GetExecutingAssembly();
        using (var archive = assembly.GetManifestResourceStream("WordSteps.Payload"))
        {
            string version;
            using (var sha = SHA256.Create())
                version = BitConverter.ToString(sha.ComputeHash(archive)).Replace("-", "").Substring(0, 16);
            archive.Position = 0;
            var runtime = Path.Combine(destination, version);
            var marker = Path.Combine(runtime, ".installed");
            if (File.Exists(marker) && File.Exists(Path.Combine(runtime, "python.exe")) &&
                File.Exists(Path.Combine(runtime, "wordsteps.html")) &&
                File.Exists(Path.Combine(runtime, "wordsteps_server.py")))
                return runtime;
            Directory.CreateDirectory(runtime);
            using (var package = new ZipArchive(archive, ZipArchiveMode.Read, true))
            {
                foreach (var entry in package.Entries)
                {
                    var path = Path.GetFullPath(Path.Combine(runtime, entry.FullName));
                    if (!path.StartsWith(Path.GetFullPath(runtime) + Path.DirectorySeparatorChar,
                        StringComparison.OrdinalIgnoreCase)) throw new InvalidDataException("安装包内容无效。");
                    Directory.CreateDirectory(Path.GetDirectoryName(path));
                    entry.ExtractToFile(path, true);
                }
            }
            File.WriteAllText(marker, version);
            return runtime;
        }
    }
}

sealed class LauncherWindow : Form
{
    readonly Label status = new Label();
    readonly Button open = new Button();
    readonly Button settings = new Button();
    readonly System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer();
    readonly string keyFile = Path.Combine(Launcher.Home, "deepseek.dat");
    Process server;
    string runtime;
    string readyFile;
    DateTime started;
    bool openWhenReady;

    internal LauncherWindow()
    {
        Text = "词间";
        Font = new Font("Microsoft YaHei UI", 9);
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(430, 190);
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = false;
        var title = new Label { Text = "词间", Font = new Font(Font.FontFamily, 18),
            AutoSize = true, Location = new Point(23, 19) };
        status.Location = new Point(26, 64);
        status.Size = new Size(375, 50);
        open.Text = "打开学习页面";
        open.SetBounds(26, 126, 121, 32);
        open.Enabled = false;
        open.Click += (sender, args) => Launcher.OpenBrowser();
        settings.Text = "设置 DeepSeek 密钥";
        settings.SetBounds(157, 126, 157, 32);
        settings.Click += (sender, args) => ConfigureKey();
        var exit = new Button { Text = "退出" };
        exit.SetBounds(324, 126, 77, 32);
        exit.Click += (sender, args) => Close();
        Controls.AddRange(new Control[] { title, status, open, settings, exit });
        timer.Interval = 125;
        timer.Tick += (sender, args) => Poll();
        Shown += (sender, args) => BeginInvoke(new Action(() => StartServer(true)));
        FormClosing += (sender, args) => StopServer();
    }

    string ReadKey()
    {
        try
        {
            if (File.Exists(keyFile))
                return Encoding.UTF8.GetString(ProtectedData.Unprotect(
                    File.ReadAllBytes(keyFile), null, DataProtectionScope.CurrentUser));
        }
        catch (CryptographicException) { }
        return "";
    }

    void ConfigureKey()
    {
        using (var dialog = new Form { Text = "DeepSeek 密钥", ClientSize = new Size(420, 130),
            StartPosition = FormStartPosition.CenterParent, FormBorderStyle = FormBorderStyle.FixedDialog,
            MaximizeBox = false, MinimizeBox = false, Font = Font })
        {
            var label = new Label { Text = "输入你自己的 DeepSeek API 密钥。留空可清除密钥。", AutoSize = true };
            label.Location = new Point(16, 15);
            var field = new TextBox { UseSystemPasswordChar = true, Text = ReadKey(), MaxLength = 512 };
            field.SetBounds(16, 45, 388, 25);
            var save = new Button { Text = "保存", DialogResult = DialogResult.OK };
            save.SetBounds(248, 86, 74, 29);
            var cancel = new Button { Text = "取消", DialogResult = DialogResult.Cancel };
            cancel.SetBounds(330, 86, 74, 29);
            dialog.Controls.AddRange(new Control[] { label, field, save, cancel });
            dialog.AcceptButton = save;
            dialog.CancelButton = cancel;
            if (dialog.ShowDialog(this) != DialogResult.OK) return;
            try
            {
                var key = field.Text.Trim();
                Directory.CreateDirectory(Launcher.Home);
                if (key.Length == 0) File.Delete(keyFile);
                else File.WriteAllBytes(keyFile, ProtectedData.Protect(
                    Encoding.UTF8.GetBytes(key), null, DataProtectionScope.CurrentUser));
                StartServer(false);
            }
            catch (Exception error) { status.Text = error.Message; }
        }
    }

    void StartServer(bool showPage)
    {
        StopServer();
        open.Enabled = false;
        settings.Enabled = false;
        status.Text = "正在启动学习页面…";
        status.Refresh();
        try
        {
            if (runtime == null) runtime = Launcher.Install(Path.Combine(Launcher.Home, "runtime"));
            readyFile = Path.Combine(Launcher.Home, Guid.NewGuid().ToString("N") + ".ready");
            var process = new ProcessStartInfo(Path.Combine(runtime, "python.exe"),
                "-E -s -B wordsteps_server.py --ready-file \"" + readyFile + "\"")
            {
                WorkingDirectory = runtime,
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardError = true
            };
            process.EnvironmentVariables["DEEPSEEK_API_KEY"] = ReadKey();
            server = Process.Start(process);
            server.ErrorDataReceived += (sender, args) => { };
            server.BeginErrorReadLine();
            started = DateTime.UtcNow;
            openWhenReady = showPage;
            timer.Start();
        }
        catch (Exception error)
        {
            StopServer();
            status.Text = "启动失败：" + error.Message;
            settings.Enabled = true;
        }
    }

    void Poll()
    {
        if (server == null || server.HasExited || DateTime.UtcNow - started > TimeSpan.FromSeconds(20))
        {
            StopServer();
            status.Text = "启动失败。请关闭占用 8766 端口的程序，再重开词间。";
            settings.Enabled = true;
            open.Enabled = false;
            return;
        }
        if (!File.Exists(readyFile)) return;
        timer.Stop();
        File.Delete(readyFile);
        status.Text = ReadKey().Length == 0
            ? "学习页面已就绪。使用 AI 功能前，请设置自己的 DeepSeek 密钥。"
            : "学习页面已就绪。可最小化此窗口，并在浏览器中学习。";
        open.Enabled = true;
        settings.Enabled = true;
        if (openWhenReady)
        {
            try { Launcher.OpenBrowser(); }
            catch { status.Text = "请在浏览器打开 " + Launcher.Address; }
        }
    }

    void StopServer()
    {
        timer.Stop();
        if (server != null)
        {
            try
            {
                if (!server.HasExited) { server.Kill(); server.WaitForExit(3000); }
            }
            catch (InvalidOperationException) { }
            finally { server.Dispose(); server = null; }
        }
        if (readyFile != null) File.Delete(readyFile);
    }
}
