#if WRITER
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.Web.Script.Serialization;
using Microsoft.Web.WebView2.Core;

partial class Editor {
    const string MarkdownFilter="Markdown 文档|*.md;*.markdown;*.mdown";
    readonly JavaScriptSerializer filesJson=new JavaScriptSerializer { MaxJsonLength=Int32.MaxValue };
    readonly HashSet<string> listed=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
    string FolderFile { get { return Path.Combine(home,"folder.txt"); } }
    string workspace;
    Draft activeDraft, opening;
    bool writing;

    public class FileRequest {
        public string id { get; set; }
        public string op { get; set; }
        public string path { get; set; }
        public string name { get; set; }
        public string destination { get; set; }
        public string markdown { get; set; }
    }
    class Draft {
        public string path, text;
        public bool bom, crlf;
    }
    void UpdateTitle() {
        Text=(activeDraft==null?"AfterInk":Path.GetFileName(activeDraft.path)+" — AfterInk")+(dirty?" *":"");
    }
    static bool Markdown(string file) {
        string ext=Path.GetExtension(file).ToLowerInvariant();
        return ext==".md" || ext==".markdown" || ext==".mdown";
    }
    static bool VisibleEntry(FileSystemInfo entry) {
        return (entry.Attributes & (FileAttributes.ReparsePoint|FileAttributes.Hidden|FileAttributes.System))==0;
    }
    // Only accept paths returned by an actual folder listing. Check all ancestors
    // again on use so a junction cannot replace a previously visible folder.
    string ListedPath(string path) {
        if (workspace!=null && path!=null && listed.Contains(path)) {
            for(string p=path;p!=null;p=Path.GetDirectoryName(p)) {
                if (String.Equals(p,workspace,StringComparison.OrdinalIgnoreCase)) return path;
                if (!VisibleEntry(new FileInfo(p))) break;
            }
        }
        throw new IOException("目录已变化，请刷新文件树。");
    }
    async Task<object> ListFolder(string folder,bool root) {
        loadedFolders.Add(folder);
        var entries=await Task.Run(()=>new DirectoryInfo(folder).EnumerateFileSystemInfos()
            .Where(x=>VisibleEntry(x) && (x is DirectoryInfo || Markdown(x.Name)))
            .Select(x=>new {path=x.FullName,name=x.Name,folder=x is DirectoryInfo})
            .OrderByDescending(x=>x.folder).ThenBy(x=>x.name,NaturalNames).ToArray());
        if(root) {
            if(workspace!=folder || watcher==null) WatchFolder(folder);
            workspace=folder;
            listed.Clear();
            loadedFolders.Clear();
            loadedFolders.Add(folder);
            if(!File.Exists(FolderFile) || folder!=lastRemembered) {
                try { File.WriteAllText(FolderFile,folder); lastRemembered=folder; }
                catch(IOException) {}
                catch(UnauthorizedAccessException) {}
            }
        }
        foreach(var x in entries) listed.Add(x.path);
        return new {path=folder,name=new DirectoryInfo(folder).Name,entries};
    }
    static Draft ReadDraft(string file) {
        byte[] bytes=File.ReadAllBytes(file);
        bool bom=bytes.Length>=3 && bytes[0]==239 && bytes[1]==187 && bytes[2]==191;
        int start=bom?3:0;
        string text=new UTF8Encoding(false,true).GetString(bytes,start,bytes.Length-start);
        if(text.Contains("\0"))throw new IOException("请选择 UTF-8 编码的 Markdown 文件。");
        return new Draft { path=file, text=text, bom=bom, crlf=text.Contains("\r\n") };
    }
    static Draft WriteDraft(string path,string markdown,Draft source) {
        bool crlf=source!=null && source.crlf, bom=source!=null && source.bom;
        string text=markdown.Replace("\r\n","\n");
        if(crlf)text=text.Replace("\n","\r\n");
        string temp=Path.Combine(Path.GetDirectoryName(path),".afterink-"+Guid.NewGuid().ToString("N")+".tmp");
        try {
            File.WriteAllText(temp,text,new UTF8Encoding(bom));
            if(source!=null && String.Equals(path,source.path,StringComparison.OrdinalIgnoreCase)) {
                if(!File.Exists(path) || (File.GetAttributes(path)&FileAttributes.ReparsePoint)!=0 ||
                    ReadDraft(path).text!=source.text)
                    throw new IOException("原文件已在外部更改或移动，请另存为其他文件。");
            }
            if(File.Exists(path)) File.Replace(temp,path,null);
            else File.Move(temp,path);
        } finally { if(File.Exists(temp)) File.Delete(temp); }
        return new Draft { path=path, text=text, bom=bom, crlf=crlf };
    }
    async Task<object> FileAction(FileRequest q) {
        switch(q.op) {
        case "restore":
            if(!File.Exists(FolderFile))return null;
            string last=File.ReadAllText(FolderFile);
            if(!Directory.Exists(last))return null;
            return await ListFolder(last,true);
        case "choose":
            using(var pick=new FolderBrowserDialog { Description="选择写作文件夹",SelectedPath=workspace??"" }) {
                if(pick.ShowDialog(this)!=DialogResult.OK)return null;
                return await ListFolder(pick.SelectedPath,true);
            }
        case "refresh":
            return workspace==null?null:await ListFolder(workspace,true);
        case "list":
            return await ListFolder(ListedPath(q.path),false);
        case "exportWord":
            return await ExportWord(q);
        case "open":
            string path;
            if(q.path==null) {
                using(var open=new OpenFileDialog { Filter=MarkdownFilter,RestoreDirectory=true }) {
                    if(workspace!=null)open.InitialDirectory=workspace;
                    if(open.ShowDialog(this)!=DialogResult.OK)return null;
                    path=open.FileName;
                }
            } else path=ListedPath(q.path);
            if(!Markdown(path))throw new IOException("请选择 Markdown 文档。");
            opening=await Task.Run(()=>ReadDraft(path));
            return new {path=opening.path,markdown=opening.text};
        case "activate":
            if(q.path!=null && (opening==null || q.path!=opening.path))throw new IOException("请重新打开文档。");
            activeDraft=q.path==null?null:opening;
            opening=null;
            dirty=false;
            UpdateTitle();
            return true;
        case "save":
        case "saveAs":
            string dest=activeDraft==null?null:activeDraft.path;
            if(dest==null || q.op=="saveAs") {
                using(var save=new SaveFileDialog {FileName=dest==null?"未命名.md":Path.GetFileName(dest),
                       Filter=MarkdownFilter,DefaultExt="md", RestoreDirectory=true}) {
                    if(dest!=null || workspace!=null)save.InitialDirectory=dest==null?workspace:Path.GetDirectoryName(dest);
                    if(save.ShowDialog(this)!=DialogResult.OK)return null;
                    dest=save.FileName;
                    if(!Markdown(dest))throw new IOException("请使用 .md 或 .markdown 扩展名。");
                }
            }
            activeDraft=await Task.Run(()=>WriteDraft(dest,q.markdown,activeDraft));
            UpdateTitle();
            return new {path=activeDraft.path};
        default: return await TreeAction(q);
        }
    }
    async void HandleFileRequest(CoreWebView2 core,string json) {
        FileRequest q;
        try { q=filesJson.Deserialize<FileRequest>(json); }
        catch(ArgumentException) { return; }
        if(q==null || q.id==null || closing)return;
        object result=null;
        string error=null;
        bool write=q.op=="save"||q.op=="saveAs"||q.op=="rename"||q.op=="move"||q.op=="recycle"||q.op=="create"||q.op=="mkdir"||q.op=="exportWord";
        if(write && writing) {
            core.PostWebMessageAsJson(filesJson.Serialize(new {files=q.id,error="请稍候，正在写入文件。"}));
            return;
        }
        try {
            if(write)writing=true;
            result=await FileAction(q);
        } catch(DecoderFallbackException) { error="请选择 UTF-8 编码的 Markdown 文件。"; }
        catch(Exception ex) { error=ex.Message; }
        finally { if(write)writing=false; }
        if(!closing && !IsDisposed)
            core.PostWebMessageAsJson(filesJson.Serialize(new {files=q.id,result,error}));
    }
}
#endif
