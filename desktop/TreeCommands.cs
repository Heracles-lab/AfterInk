#if WRITER
using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.VisualBasic.FileIO;

partial class Editor {
    FileSystemWatcher watcher;
    readonly HashSet<string> loadedFolders=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
    string lastRemembered;
    CancellationTokenSource search;

    [DllImport("shlwapi.dll",CharSet=CharSet.Unicode,ExactSpelling=true)]
    static extern int StrCmpLogicalW(string a,string b);
    static readonly IComparer<string> NaturalNames=Comparer<string>.Create(StrCmpLogicalW);

    void WatchFolder(string folder) {
        if(watcher!=null)watcher.Dispose();
        if(search!=null)search.Cancel();
        watcher=null;
        try {
            var next=new FileSystemWatcher(folder) {
                NotifyFilter=NotifyFilters.FileName|NotifyFilters.DirectoryName,
                IncludeSubdirectories=true, SynchronizingObject=this
            };
            watcher=next;
            next.Created+=TreeChanged;
            next.Deleted+=TreeChanged;
            next.Renamed+=TreeChanged;
            next.Error+=TreeChanged;
            next.EnableRaisingEvents=true;
        } catch(Exception ex) {
            if(!(ex is IOException || ex is ArgumentException || ex is UnauthorizedAccessException ||
                 ex is System.ComponentModel.Win32Exception))throw;
            if(watcher!=null)watcher.Dispose();
            watcher=null;
        }
    }
    void TreeChanged(object sender,EventArgs e) {
        if(closing || sender!=watcher)return;
        var change=e as FileSystemEventArgs;
        if(change!=null) {
            // Unopened branches are read on demand. Don't rebuild the tree for
            // temp files or unrelated activity elsewhere under a large root.
            try {
                if(!loadedFolders.Contains(Path.GetDirectoryName(change.FullPath)))return;
                var rename=change as RenamedEventArgs;
                bool wasListed=listed.Contains(change.FullPath)||(rename!=null && listed.Contains(rename.OldFullPath));
                if(!wasListed && !Markdown(change.FullPath) && !Directory.Exists(change.FullPath))return;
            } catch(ArgumentException) { return; }
              catch(PathTooLongException) { return; }
        }
        if(e is ErrorEventArgs) {
            watcher.Dispose();
            watcher=null;
        }
        Deliver(main,"{\"treeChanged\":true}");
    }

    string FolderTarget(string path) {
        if(workspace==null)throw new IOException("请先打开文件夹。");
        if(path!=workspace)ListedPath(path);
        if(!Directory.Exists(path))throw new IOException("目标文件夹已移动，请刷新。");
        return path;
    }
    static bool Inside(string path,string parent) {
        return path!=null && (String.Equals(path,parent,StringComparison.OrdinalIgnoreCase) ||
            path.StartsWith(parent.TrimEnd('\\')+"\\",StringComparison.OrdinalIgnoreCase));
    }
    static string NewName(string folder,string name,bool document) {
        name=(name??"").Trim();
        if(name.Length==0 || name.EndsWith(".") || name.IndexOfAny(Path.GetInvalidFileNameChars())!=-1 ||
           Regex.IsMatch(name,@"^(con|prn|aux|nul|com[1-9]|lpt[1-9])\s*(\.|$)",RegexOptions.IgnoreCase))
            throw new IOException("请输入有效的 Windows 文件名。");
        if(document && !Markdown(name))name+=".md";
        string path=Path.Combine(folder,name);
        if(File.Exists(path)||Directory.Exists(path))throw new IOException("已存在同名文件或文件夹，请换一个名称。");
        return path;
    }
    object ChangeEntry(FileRequest q) {
        if(q.op=="create"||q.op=="mkdir") {
            string dest=NewName(FolderTarget(q.path),q.name,q.op=="create");
            if(q.op=="mkdir")Directory.CreateDirectory(dest);
            else using(File.Open(dest,FileMode.CreateNew,FileAccess.Write,FileShare.None)) {}
            listed.Add(dest);
            return new {path=dest};
        }
        string source=ListedPath(q.path);
        bool directory=Directory.Exists(source);
        if(!directory && !Markdown(source))throw new IOException("只支持 Markdown 文档。");
        bool affected=activeDraft!=null && Inside(activeDraft.path,source);
        if(q.op=="recycle") {
            // Never perform a recursive delete ourselves. Keep the shell's own
            // warnings and cancel handling, including on non-recyclable volumes.
            try {
                if(directory)FileSystem.DeleteDirectory(source,UIOption.AllDialogs,RecycleOption.SendToRecycleBin,UICancelOption.ThrowException);
                else FileSystem.DeleteFile(source,UIOption.AllDialogs,RecycleOption.SendToRecycleBin,UICancelOption.ThrowException);
            } catch(OperationCanceledException) { return null; }
            if(Directory.Exists(source)||File.Exists(source))return null;
            if(affected) { activeDraft=null; dirty=true; UpdateTitle(); }
            return new {removed=true,affected};
        }
        string destination;
        if(q.op=="move") {
            string target=FolderTarget(q.destination);
            if(directory && Inside(target,source))throw new IOException("不能把文件夹移入自身或子目录。");
            destination=NewName(target,Path.GetFileName(source),false);
        } else {
            destination=NewName(Path.GetDirectoryName(source),q.name,!directory);
        }
        if(directory)Directory.Move(source,destination);
        else File.Move(source,destination);
        listed.RemoveWhere(p=>Inside(p,source));
        listed.Add(destination);
        if(affected) {
            activeDraft.path=destination+activeDraft.path.Substring(source.Length);
            UpdateTitle();
        }
        return new {path=destination,affected,active=affected?activeDraft.path:null};
    }
    static List<string> FindDocuments(string root,string filter,CancellationToken token) {
        var result=new List<string>();
        var folders=new Queue<string>();
        folders.Enqueue(root);
        while(folders.Count>0 && result.Count<80) {
            token.ThrowIfCancellationRequested();
            try {
                foreach(var x in new DirectoryInfo(folders.Dequeue()).EnumerateFileSystemInfos()) {
                    token.ThrowIfCancellationRequested();
                    if(!VisibleEntry(x))continue;
                    if(x is DirectoryInfo)folders.Enqueue(x.FullName);
                    else if(Markdown(x.Name) && x.Name.IndexOf(filter,StringComparison.CurrentCultureIgnoreCase)>=0) {
                        result.Add(x.FullName);
                        if(result.Count>=80)break;
                    }
                }
            } catch(UnauthorizedAccessException) {} catch(IOException) {}
        }
        return result;
    }
    async Task<object> TreeAction(FileRequest q) {
        switch(q.op) {
        case "find":
            if(search!=null)search.Cancel();
            if(workspace==null||String.IsNullOrWhiteSpace(q.name))return new string[0];
            string root=workspace;
            using(var request=new CancellationTokenSource()) {
                search=request;
                try {
                    var paths=await Task.Run(()=>FindDocuments(root,q.name,request.Token));
                    if(request.IsCancellationRequested)return null;
                    listed.UnionWith(paths);
                    return paths;
                } catch(OperationCanceledException) { return null; }
                finally { if(search==request)search=null; }
            }
        case "explorer":
            string path=q.path==workspace?FolderTarget(q.path):ListedPath(q.path);
            System.Diagnostics.Process.Start(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows),"explorer.exe"),
                (path==workspace?"":"/select,")+"\""+path+"\"");
            return true;
        case "create": case "mkdir": case "rename": case "move": case "recycle":
            return ChangeEntry(q);
        default: throw new IOException("无法识别文件操作。");
        }
    }
}
#endif
