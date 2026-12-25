function markdownFilename(title:string){
  const base=title.replace(/[\\/:*?"<>|]/g,'-').replace(/\.md$/i,'').trim() || 'Document'
  // Keep the suffix even when the title contains multi-byte characters.
  const encoder=new TextEncoder()
  let name=''
  let bytes=0
  for(const char of base){
    bytes+=encoder.encode(char).length
    if(bytes>240)break
    name+=char
  }
  return name+'.md'
}

export function downloadMarkdown(title:string,text:string){
  const url=URL.createObjectURL(new Blob([text],{type:'text/markdown;charset=utf-8'}))
  const link=document.createElement('a')
  link.href=url
  link.download=markdownFilename(title)
  link.click()
  setTimeout(()=>URL.revokeObjectURL(url),1000)
}
