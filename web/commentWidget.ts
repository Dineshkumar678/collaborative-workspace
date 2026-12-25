import {StateEffect,StateField} from '@codemirror/state'
import {Decoration,EditorView,WidgetType,type DecorationSet} from '@codemirror/view'

// CodeMirror reserves space after the paragraph. React owns the form inside it.
class Composer extends WidgetType {
  constructor(readonly element:HTMLElement){super()}
  toDOM(){return this.element}
  eq(other:Composer){return other.element===this.element}
  get estimatedHeight(){return 200}
}

export const showComposer=StateEffect.define<{from:number,to:number,element:HTMLElement}|null>()
export const commentWidget=StateField.define<DecorationSet>({
  create:()=>Decoration.none,
  update(previous,tr){
    for(const effect of tr.effects){
      if(!effect.is(showComposer))continue
      if(!effect.value)return Decoration.none
      const {from,to,element}=effect.value
      const end=tr.newDoc.lineAt(to).to
      return Decoration.set([
        Decoration.mark({class:'comment-highlight'}).range(from,to),
        Decoration.widget({widget:new Composer(element),block:true,side:1}).range(end)
      ])
    }
    return previous.map(tr.changes)
  },
  provide:field=>EditorView.decorations.from(field)
})
