#if WRITER
using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.Web.Script.Serialization;

partial class Editor {
    async Task<object> ExportWord(FileRequest request) {
        string source=activeDraft==null?null:activeDraft.path;
        string markdown=request.markdown;
        if(request.path!=null) {
            // A context-menu export of a different document never changes
            // the active draft, the pending open operation or the dirty flag.
            source=ListedPath(request.path);
            if(!Markdown(source))throw new IOException("请选择 Markdown 文档。");
            markdown=await Task.Run(()=>ReadDraft(source).text);
        }
        if(markdown==null)throw new IOException("没有可导出的正文。");
        string folder=source==null?null:Path.GetDirectoryName(source);
        string destination;
        using(var dialog=new SaveFileDialog {
            Title="导出为 Word",Filter="Word 文档 (*.docx)|*.docx",DefaultExt="docx",
            RestoreDirectory=true,AddExtension=true,OverwritePrompt=true,
            FileName=source==null?"未命名.docx":Path.ChangeExtension(Path.GetFileName(source),".docx")
        }) {
            if(folder!=null||workspace!=null)dialog.InitialDirectory=folder??workspace;
            if(dialog.ShowDialog(this)!=DialogResult.OK)return null;
            destination=dialog.FileName;
        }
        if(!String.Equals(Path.GetExtension(destination),".docx",StringComparison.OrdinalIgnoreCase))
            throw new IOException("请使用 .docx 扩展名。");
        bool replace=File.Exists(destination);
        int skipped=await Task.Run(()=>ConvertWord(markdown,folder,destination,replace));
        return new {path=destination,skipped};
    }

    int ConvertWord(string markdown,string folder,string destination,bool replace) {
        var serializer=new JavaScriptSerializer {MaxJsonLength=Int32.MaxValue};
        byte[] input=Encoding.UTF8.GetBytes(serializer.Serialize(new {markdown,folder}));
        var options=new ProcessStartInfo(Path.Combine(root,"node.exe"),"--no-warnings export-word.mjs") {
            WorkingDirectory=root,UseShellExecute=false,CreateNoWindow=true,
            RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true
        };
        string temp=Path.Combine(Path.GetDirectoryName(destination),".afterink-"+Guid.NewGuid().ToString("N")+".tmp");
        try {
            int skipped;
            using(var output=new FileStream(temp,FileMode.CreateNew,FileAccess.Write,FileShare.None))
            using(var process=Process.Start(options)) {
                var errors=process.StandardError.ReadToEndAsync();
                var copy=process.StandardOutput.BaseStream.CopyToAsync(output);
                try {
                    using(var stream=process.StandardInput.BaseStream)stream.Write(input,0,input.Length);
                    if(!process.WaitForExit(60000))throw new IOException("导出超时，请检查文档及图片大小后重试。");
                    copy.GetAwaiter().GetResult();
                    var result=Regex.Match(errors.GetAwaiter().GetResult(),@"skipped=(\d+)");
                    if(process.ExitCode!=0 || output.Length==0 || !result.Success)
                        throw new IOException("Word 转换失败，请检查文档格式后重试。");
                    skipped=Int32.Parse(result.Groups[1].Value);
                } finally {
                    if(!process.HasExited)process.Kill();
                }
            }
            // Publish only a completed conversion. Keep an existing file on failure.
            if(replace)File.Replace(temp,destination,null);
            else File.Move(temp,destination);
            return skipped;
        } finally {
            if(File.Exists(temp))File.Delete(temp);
        }
    }
}
#endif
