#if WRITER
using System;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.Web.WebView2.Core;

partial class Editor {
    class KeyRequest {
        public string id {get; set;}
        public KeyOptions data {get; set;}
    }
    class KeyOptions {
        public string op {get; set;}
        public string key {get; set;}
        public bool remember {get; set;}
    }
    string KeyFile { get {return Path.Combine(home,"data","deepseek.dpapi");} }

    // Only ciphertext touches disk. Replace the existing entry after a complete write.
    void PersistKey(string value) {
        byte[] plain=Encoding.UTF8.GetBytes(value);
        string temp=KeyFile+"."+Guid.NewGuid().ToString("N");
        try {
            File.WriteAllBytes(temp,ProtectedData.Protect(plain,null,DataProtectionScope.CurrentUser));
            if(File.Exists(KeyFile))File.Replace(temp,KeyFile,null);
            else File.Move(temp,KeyFile);
        } finally {
            Array.Clear(plain,0,plain.Length);
            if(File.Exists(temp))File.Delete(temp);
        }
    }
    string ReadKey() {
        byte[] plain=ProtectedData.Unprotect(File.ReadAllBytes(KeyFile),null,DataProtectionScope.CurrentUser);
        try { return Encoding.UTF8.GetString(plain); }
        finally { Array.Clear(plain,0,plain.Length); }
    }

    // Reply to the WebView with metadata only. A recovered key goes directly to the worker pipe.
    string WriterKey(CoreWebView2 core,string json) {
        KeyRequest request;
        try { request=filesJson.Deserialize<KeyRequest>(json); }
        catch(ArgumentException){return null;}
        if(request==null||request.data==null)return null;
        string id=request.id;
        var data=request.data;
        try {
            if(data.op=="status"){
                core.PostWebMessageAsJson(filesJson.Serialize(new {id,status=200,body=new {saved=File.Exists(KeyFile)}}));
                return null;
            }
            if(data.op=="forget"){
                File.Delete(KeyFile);
                return filesJson.Serialize(new {id,path="logout",data=new {}});
            }
            if(data.op!="login")return null;
            bool reuse=String.IsNullOrEmpty(data.key);
            string value=reuse?ReadKey():data.key;
            if(!Regex.IsMatch(value,@"\A\S{8,256}\z")){
                core.PostWebMessageAsJson(filesJson.Serialize(new {id,status=400,body=new {error="请检查密钥格式"}}));
                return null;
            }
            if(!data.remember)File.Delete(KeyFile);
            else if(!reuse)PersistKey(value);
            return filesJson.Serialize(new {id,path="login",data=new {key=value,remembered=data.remember}});
        } catch(Exception) {
            string error=data.op=="forget"?"无法删除密钥，请检查本机文件权限":
                "无法读取或保存密钥，请重新输入并检查 Windows 账户和文件权限";
            core.PostWebMessageAsJson(filesJson.Serialize(new {id,status=500,body=new {error}}));
            return null;
        }
    }
}
#endif
