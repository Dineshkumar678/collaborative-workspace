import {useLayoutEffect,useRef,type ReactNode} from 'react'

export function Modal({className,label,close,children}:{
  className:string,label:string,close:()=>void,children:ReactNode
}){
  const ref=useRef<HTMLDialogElement>(null)
  useLayoutEffect(()=>{
    const dialog=ref.current!
    dialog.showModal()
    return ()=>dialog.close()
  },[])
  return <dialog ref={ref} aria-labelledby={label} className={className}
    onCancel={e=>{e.preventDefault();close()}}>{children}</dialog>
}
