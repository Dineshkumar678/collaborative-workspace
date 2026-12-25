import {StateField} from '@codemirror/state'
import {Decoration,EditorView,type DecorationSet} from '@codemirror/view'

// Installed only while disconnected. Map highlights as the local text moves.
export const offlineMarks=StateField.define<DecorationSet>({
  create:()=>Decoration.none,
  update(previous,tr){
    const marks=previous.map(tr.changes)
    if(!tr.docChanged)return marks
    const add:ReturnType<Decoration['range']>[]=[]
    tr.changes.iterChangedRanges((_a,_b,from,to)=>{
      if(to>from)add.push(Decoration.mark({class:'offline-edit'}).range(from,to))
    })
    return marks.update({add})
  },
  provide:field=>EditorView.decorations.from(field)
})
