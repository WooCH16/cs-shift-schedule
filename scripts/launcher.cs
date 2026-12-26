// CS근무표 한 파일 실행기 (C# 5, .NET Framework 4.5+ — 윈도우 10/11 에 기본으로 들어 있음)
// 프로그램 폴더 전체를 zip 으로 품고 있다가,
//   처음 실행(또는 새 버전)일 때만 %LOCALAPPDATA%\CS근무표\app\<빌드번호> 에 풀고,
//   그 뒤로는 바로 CS근무표.exe 를 실행한다.
// 이 실행기 옆에 '처음데이터.json' 이 있으면 그것을 처음 데이터로 쓰게 넘긴다 (CS_SEED_DIR).
// 인터넷 연결은 하지 않는다 (업데이트는 프로그램의 updater.js 가 한다).
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("CS근무표")]
[assembly: AssemblyProduct("CS근무표")]
[assembly: AssemblyDescription("CS근무표 — 로컬 전용 근무표")]
[assembly: AssemblyVersion("1.0.0.0")]

static class Launcher
{
    const string BUILD = "__BUILD__";
    const string APP_EXE = "CS근무표.exe";

    [STAThread]
    static int Main(string[] args)
    {
        string root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "CS근무표", "app");
        string dir = Path.Combine(root, BUILD);
        string exe = Path.Combine(dir, APP_EXE);

        if (!File.Exists(Path.Combine(dir, ".ok")) || !File.Exists(exe))
        {
            Exception error = null;
            Application.EnableVisualStyles();
            Form form = new Form();
            form.Text = "CS근무표";
            form.FormBorderStyle = FormBorderStyle.FixedDialog;
            form.ControlBox = false;
            form.StartPosition = FormStartPosition.CenterScreen;
            form.ClientSize = new Size(360, 90);
            try { form.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }
            Label label = new Label();
            label.Text = "준비하고 있어요… (새 버전은 처음 한 번만)";
            label.Dock = DockStyle.Fill;
            label.TextAlign = ContentAlignment.MiddleCenter;
            label.Font = new Font("Malgun Gothic", 10f);
            form.Controls.Add(label);
            form.Shown += delegate
            {
                Thread t = new Thread(delegate ()
                {
                    try { Extract(root, dir); } catch (Exception e) { error = e; }
                    form.BeginInvoke(new Action(form.Close));
                });
                t.IsBackground = true;
                t.Start();
            };
            Application.Run(form);
            if (error != null)
            {
                MessageBox.Show("프로그램을 준비하지 못했어요.\n" + error.Message, "CS근무표", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return 1;
            }
        }

        ProcessStartInfo psi = new ProcessStartInfo(exe);
        psi.UseShellExecute = false;
        psi.WorkingDirectory = dir;
        psi.EnvironmentVariables["CS_SEED_DIR"] = Path.GetDirectoryName(Application.ExecutablePath);
        psi.EnvironmentVariables["CS_LAUNCHER"] = Application.ExecutablePath;   // 업데이트할 때 바꿔 끼울 파일
        StringBuilder sb = new StringBuilder();
        foreach (string a in args) sb.Append(" \"").Append(a.Replace("\"", "\\\"")).Append('"');
        psi.Arguments = sb.ToString().Trim();
        Process.Start(psi);
        return 0;
    }

    static void Extract(string root, string dir)
    {
        Directory.CreateDirectory(root);
        string tmp = dir + ".tmp";
        if (Directory.Exists(tmp)) Directory.Delete(tmp, true);
        Directory.CreateDirectory(tmp);
        string tmpFull = Path.GetFullPath(tmp) + Path.DirectorySeparatorChar;
        using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("app.zip"))
        using (ZipArchive zip = new ZipArchive(s, ZipArchiveMode.Read))
        {
            foreach (ZipArchiveEntry entry in zip.Entries)
            {
                string target = Path.GetFullPath(Path.Combine(tmp, entry.FullName));
                if (!target.StartsWith(tmpFull, StringComparison.OrdinalIgnoreCase)) continue;   // 폴더 밖으로 나가는 이름은 무시
                if (entry.FullName.EndsWith("/") || entry.FullName.EndsWith("\\")) { Directory.CreateDirectory(target); continue; }
                Directory.CreateDirectory(Path.GetDirectoryName(target));
                entry.ExtractToFile(target, true);
            }
        }
        File.WriteAllText(Path.Combine(tmp, ".ok"), BUILD);
        if (Directory.Exists(dir)) Directory.Delete(dir, true);
        Directory.Move(tmp, dir);
        // 예전 버전 폴더는 지운다 (실행 중이면 그냥 둔다)
        foreach (string old in Directory.GetDirectories(root))
        {
            if (string.Equals(Path.GetFullPath(old), Path.GetFullPath(dir), StringComparison.OrdinalIgnoreCase)) continue;
            try
            {
                // 이름 바꾸기는 그 안의 프로그램이 켜져 있으면 실패한다 → 쓰는 중인 버전은 파일 하나도 건드리지 않는다
                string gone = old.EndsWith(".del") ? old : old + ".del";
                if (gone != old) Directory.Move(old, gone);
                Directory.Delete(gone, true);
            }
            catch { }
        }
    }
}
