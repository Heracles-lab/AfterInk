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

partial class Editor : Form {
    const string Origin = "https://app.jiaozi.example";
    readonly string home = Environment.GetEnvironmentVariable("JIAOZI_HOME") ?? Directory.GetParent(Application.StartupPath).FullName;
    readonly string root = Application.StartupPath;
    Process worker;
    CoreWebView2Environment environment;
    WebView2 main, comparison;
    Form tools;
    bool closing;
#if WRITER
    bool dirty;
    bool darkFrame;
    string ThemeFile { get { return Path.Combine(home,"theme.txt"); } }
    const int DwmDarkMode=20, DwmBorderColor=34, DwmCaptionColor=35, DwmTextColor=36;
    const int DwmColorNone=-2, DwmColorDefault=-1;

    [DllImport("dwmapi.dll")]
    static extern int DwmSetWindowAttribute(IntPtr hwnd,int attribute,ref int value,int size);

    int SetFrameAttribute(int attribute,int value) {
        return DwmSetWindowAttribute(Handle,attribute,ref value,sizeof(int));
    }
    void ApplyFrame() {
        bool contrast=SystemInformation.HighContrast;
        BackColor=darkFrame?Color.FromArgb(26,26,26):Color.White;
        if (main!=null && !main.IsDisposed) main.DefaultBackgroundColor=BackColor;
        int dark=darkFrame && !contrast?1:0;
        // Older Windows builds ignore unsupported color attributes.
        if (SetFrameAttribute(DwmDarkMode,dark)<0) SetFrameAttribute(19,dark);
        SetFrameAttribute(DwmBorderColor,contrast?DwmColorDefault:DwmColorNone);
        SetFrameAttribute(DwmCaptionColor,contrast?DwmColorDefault:ColorTranslator.ToWin32(BackColor));
        SetFrameAttribute(DwmTextColor,contrast?DwmColorDefault:(darkFrame?0xE6E6E6:0x363636));
    }
    protected override void OnHandleCreated(EventArgs e) {
        base.OnHandleCreated(e);
        ApplyFrame();
    }
    void SyncTheme(bool dark) {
        darkFrame=dark;
        ApplyFrame();
        // Cache only the chrome preference so the window can paint before WebView2 loads.
        try { File.WriteAllText(ThemeFile,dark?"dark":"light"); }
        catch(IOException) {}
        catch(UnauthorizedAccessException) {}
    }
    protected override void OnFormClosing(FormClosingEventArgs e) {
        base.OnFormClosing(e);
        if (writing) { e.Cancel=true; return; }
        if (dirty && !e.Cancel && MessageBox.Show(this,
            "稿件还有未保存的改动。关闭会丢失这些改动。\n可选择“否”返回，按 Ctrl+S 另存为 Markdown。\n\n仍要关闭吗？",
            "AfterInk",MessageBoxButtons.YesNo,MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)!=DialogResult.Yes)
            e.Cancel=true;
    }
#endif

    [DllImport("user32.dll")]
    static extern bool SetProcessDPIAware();
    [STAThread]
    static void Main() {
        SetProcessDPIAware();
        Application.EnableVisualStyles();
        Application.Run(new Editor());
    }
    public Editor() {
        Text = "AfterInk";
#if !WRITER
        Text += " · 测试版";
#endif
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        StartPosition = FormStartPosition.CenterScreen;
        Size = new Size(Math.Min(1300,Screen.PrimaryScreen.WorkingArea.Width),Math.Min(840,Screen.PrimaryScreen.WorkingArea.Height));
        MinimumSize = new Size(640,480);
#if WRITER
        ShowIcon=false;
        WindowState=FormWindowState.Maximized;
        try { darkFrame=File.Exists(ThemeFile) && File.ReadAllText(ThemeFile)=="dark"; }
        catch(IOException) {}
        catch(UnauthorizedAccessException) {}
#else
        BackColor = Color.FromArgb(21,25,27);
#endif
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
                            MessageBox.Show(this,"纠错服务已退出，请先复制正文，再重新打开 AfterInk。","AfterInk");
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
                MessageBox.Show(this,"启动失败，请检查 WebView2 运行时和本机数据目录。\n"+e.Message,"AfterInk");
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
#if !WRITER
            if (e.Uri==Origin+"/connect") BeginInvoke(new Action(OpenComparison));
#endif
            if (e.Uri==Origin+"/") BeginInvoke(new Action(ReturnToEditor));
        };
        core.WebMessageReceived += (sender,e)=>{
            if (closing || e.Source!=Origin+path) return;
            string json = e.TryGetWebMessageAsString();
            if (json==null) return;
#if WRITER
            if (json.StartsWith("key:",StringComparison.Ordinal)) {
                json=WriterKey(core,json.Substring(4));
                if(json==null)return;
            }
            if (json=="theme:dark" || json=="theme:light") {
                SyncTheme(json=="theme:dark");
                return;
            }
            if (json=="dirty" || json=="clean") {
                dirty=json=="dirty";
                UpdateTitle();
                return;
            }
            if (json.StartsWith("files:",StringComparison.Ordinal)) {
                BeginInvoke(new Action(()=>HandleFileRequest(core,json.Substring(6))));
                return;
            }
#endif
            if (worker.HasExited) return;
            if (json.Contains("\n") || json.Contains("\r")) return;
            byte[] bytes = Encoding.UTF8.GetBytes(json+"\n");
            try {
                var stream = worker.StandardInput.BaseStream;
                stream.Write(bytes,0,bytes.Length);
                stream.Flush();
            } catch (IOException) {}
        };
#if WRITER
        core.DownloadStarting += (sender,e)=>{ e.Cancel=true; };
        core.Settings.AreBrowserAcceleratorKeysEnabled=false;
#else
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
#endif
        core.Navigate(Origin+path);
    }
    void ReturnToEditor() {
        if (tools!=null) tools.Close();
        Activate();
        main.Focus();
    }
    async void OpenComparison() {
        if (tools!=null) { tools.Activate(); return; }
        tools = new Form { Text="AfterInk · A/B 验证", Icon=Icon, Size=new Size(940,720), StartPosition=FormStartPosition.CenterParent, BackColor=BackColor };
        tools.FormClosed += (sender,e)=>{ comparison=null; tools=null; };
        comparison = NewView(tools);
        tools.Show(this);
        try { await Initialize(comparison,"/connect.html"); }
        catch(Exception e){ if (tools!=null) MessageBox.Show(tools,e.Message,"AfterInk"); }
    }
    protected override void OnFormClosed(FormClosedEventArgs args) {
        closing=true;
#if WRITER
        if(watcher!=null)watcher.Dispose();
        if(search!=null)search.Cancel();
#endif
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
