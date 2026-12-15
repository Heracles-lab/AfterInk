using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

class Editor : Form {
    const string Origin = "https://app.jiaozi.example";
    readonly string home = Environment.GetEnvironmentVariable("JIAOZI_HOME") ?? Directory.GetParent(Application.StartupPath).FullName;
    readonly string root = Application.StartupPath;
    Process worker;
    CoreWebView2Environment environment;
    WebView2 main, comparison;
    Form tools;
    bool closing;

    [DllImport("user32.dll")]
    static extern bool SetProcessDPIAware();
    [STAThread]
    static void Main() {
        SetProcessDPIAware();
        Application.EnableVisualStyles();
        Application.Run(new Editor());
    }
    public Editor() {
        Text = "AfterInk · 迟墨";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        StartPosition = FormStartPosition.CenterScreen;
        Size = new Size(Math.Min(1300,Screen.PrimaryScreen.WorkingArea.Width),Math.Min(840,Screen.PrimaryScreen.WorkingArea.Height));
        MinimumSize = new Size(640,480);
        BackColor = Color.FromArgb(21,25,27);
    }
    protected override async void OnShown(EventArgs args) {
        base.OnShown(args);
        try {
            string data = Directory.CreateDirectory(Path.Combine(home,"data")).FullName;
            var info = new ProcessStartInfo(Path.Combine(root,"node.exe"),"--no-warnings worker.mjs \""+data+"\"");
            info.UseShellExecute = false;
            info.CreateNoWindow = true;
            info.WorkingDirectory = root;
            info.RedirectStandardInput = info.RedirectStandardOutput = true;
            info.StandardOutputEncoding = new UTF8Encoding(false);
            worker = Process.Start(info);
            worker.OutputDataReceived += (sender,e) => {
                if (closing || IsDisposed) return;
                string line = e.Data;
                try {
                    BeginInvoke(new Action(()=>{
                        if (closing) return;
                        if (line==null) {
                            MessageBox.Show(this,"纠错服务已退出，请先复制正文，再重新打开迟墨。","AfterInk · 迟墨");
                            return;
                        }
                        if (!line.StartsWith("{\"id\":")) return;
                        Deliver(main,line);
                        Deliver(comparison,line);
                    }));
                } catch (InvalidOperationException) {}
            };
            worker.BeginOutputReadLine();
            environment = await CoreWebView2Environment.CreateAsync(null,Path.Combine(home,"WebView2"));
            if (closing) return;
            main = NewView(this);
            await Initialize(main,"/index.html");
        } catch(Exception e) {
            if (!closing) {
                MessageBox.Show(this,"启动失败，请检查 WebView2 运行时和本机数据目录。\n"+e.Message,"AfterInk · 迟墨");
                Close();
            }
        }
    }
    void Deliver(WebView2 view,string message) {
        if (view!=null && !view.IsDisposed && view.CoreWebView2!=null)
            view.CoreWebView2.PostWebMessageAsJson(message);
    }
    WebView2 NewView(Form form) {
        var view = new WebView2 { Dock=DockStyle.Fill, DefaultBackgroundColor=BackColor };
        form.Controls.Add(view);
        return view;
    }
    async Task Initialize(WebView2 view,string path) {
        await view.EnsureCoreWebView2Async(environment);
        var core = view.CoreWebView2;
        core.SetVirtualHostNameToFolderMapping("app.jiaozi.example",Path.Combine(root,"web"),CoreWebView2HostResourceAccessKind.DenyCors);
        core.Settings.IsPasswordAutosaveEnabled = false;
        core.Settings.IsGeneralAutofillEnabled = false;
        core.Settings.AreDevToolsEnabled = false;
        core.Settings.AreDefaultContextMenusEnabled = false;
        core.NavigationStarting += (sender,e)=>{
            e.Cancel = e.Uri!=Origin+path;
            if (e.Uri==Origin+"/") BeginInvoke(new Action(ReturnToEditor));
        };
        core.NewWindowRequested += (sender,e)=>{
            e.Handled = true;
            if (e.Uri==Origin+"/connect") BeginInvoke(new Action(OpenComparison));
            if (e.Uri==Origin+"/") BeginInvoke(new Action(ReturnToEditor));
        };
        core.WebMessageReceived += (sender,e)=>{
            if (closing || worker.HasExited || e.Source!=Origin+path) return;
            string json = e.TryGetWebMessageAsString();
            if (json.Contains("\n") || json.Contains("\r")) return;
            byte[] bytes = Encoding.UTF8.GetBytes(json+"\n");
            try {
                var stream = worker.StandardInput.BaseStream;
                stream.Write(bytes,0,bytes.Length);
                stream.Flush();
            } catch (IOException) {}
        };
        core.DownloadStarting += async (sender,e)=>{
            if (!e.DownloadOperation.Uri.StartsWith("blob:"+Origin+"/")) { e.Cancel=true; return; }
            var wait = e.GetDeferral();
            try {
                await Task.Yield();
                using(var save=new SaveFileDialog { FileName=Path.GetFileName(e.ResultFilePath), Filter="JSON 文件|*.json",DefaultExt="json" }) {
                    if (view.IsDisposed || save.ShowDialog(view.FindForm())!=DialogResult.OK) e.Cancel=true;
                    else e.ResultFilePath=save.FileName;
                }
            } finally { wait.Complete(); }
        };
        core.Navigate(Origin+path);
    }
    void ReturnToEditor() {
        if (tools!=null) tools.Close();
        Activate();
        main.Focus();
    }
    async void OpenComparison() {
        if (tools!=null) { tools.Activate(); return; }
        tools = new Form { Text="AfterInk · 迟墨 · A/B 验证", Icon=Icon, Size=new Size(940,720), StartPosition=FormStartPosition.CenterParent, BackColor=BackColor };
        tools.FormClosed += (sender,e)=>{ comparison=null; tools=null; };
        comparison = NewView(tools);
        tools.Show(this);
        try { await Initialize(comparison,"/connect.html"); }
        catch(Exception e){ if (tools!=null) MessageBox.Show(tools,e.Message,"AfterInk · 迟墨"); }
    }
    protected override void OnFormClosed(FormClosedEventArgs args) {
        closing=true;
        if (worker!=null) {
            try {
                worker.StandardInput.Close();
                if (!worker.WaitForExit(2000)) worker.Kill();
            } catch(InvalidOperationException) {}
            worker.Dispose();
        }
        base.OnFormClosed(args);
    }
}
