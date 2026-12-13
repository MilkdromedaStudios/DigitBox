// CodeMirror 6 editor for Studio. Loaded only on the IDE page (dynamic
// import), so the rest of DigitBox doesn't pay for it.
import { useEffect, useRef } from "react";
import { EditorView, basicSetup } from "codemirror";
import { EditorState, Compartment } from "@codemirror/state";
import { keymap } from "@codemirror/view";
import { indentWithTab } from "@codemirror/commands";
import { javascript } from "@codemirror/lang-javascript";
import { html } from "@codemirror/lang-html";
import { css } from "@codemirror/lang-css";
import { json } from "@codemirror/lang-json";
import { oneDark } from "@codemirror/theme-one-dark";

function languageFor(path) {
  if (/\.(m?js)$/i.test(path)) return javascript();
  if (/\.html?$/i.test(path)) return html();
  if (/\.css$/i.test(path)) return css();
  if (/\.(json|gltf)$/i.test(path)) return json();
  if (/\.svg$/i.test(path)) return html();
  return [];
}

export default function CodeEditor({ path, value, onChange, onSave, readOnly = false, dark = true }) {
  const host = useRef(null);
  const view = useRef(null);
  const latest = useRef({ onChange, onSave });
  latest.current = { onChange, onSave };
  const settings = useRef(new Compartment());

  useEffect(() => {
    const state = EditorState.create({
      doc: value,
      extensions: [
        basicSetup,
        keymap.of([
          indentWithTab,
          { key: "Mod-s", preventDefault: true, run: () => { latest.current.onSave?.(); return true; } },
        ]),
        settings.current.of([languageFor(path), dark ? oneDark : [], EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) latest.current.onChange?.(update.state.doc.toString());
        }),
        EditorView.theme({ "&": { height: "100%", fontSize: "14px" }, ".cm-scroller": { fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" } }),
      ],
    });
    view.current = new EditorView({ state, parent: host.current });
    return () => view.current?.destroy();
    // A new editor per file keeps undo history separate for each file.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  // Content replaced from outside (AI apply, restore, reload).
  useEffect(() => {
    const v = view.current;
    if (v && v.state.doc.toString() !== value) v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: value } });
  }, [value]);

  useEffect(() => {
    view.current?.dispatch({ effects: settings.current.reconfigure([languageFor(path), dark ? oneDark : [], EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)]) });
  }, [dark, readOnly, path]);

  return <div className="st-code" ref={host} />;
}
