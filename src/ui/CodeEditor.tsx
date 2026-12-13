import { platform, View } from "nsh";
import { Editor } from "nsh/base";
import type { EditorRef } from "nsh/base";

export function CodeEditor(props: {
  value: string;
  onChange?: (value: string) => void;
  language?: string;
  readOnly?: boolean;
  softWrap?: boolean;
  searchQuery?: string;
  fontSize?: number;
  lineHeight?: number;
  editorRef?: (ref: EditorRef) => void;
  class?: string;
}) {
  return (
    <View
      class={`rounded-(--radius-card) border border-border bg-code-bg overflow-hidden ${
        props.class ?? "flex-1 min-h-0"
      }`}
    >
      <Editor
        ref={props.editorRef}
        value={props.value}
        language={props.language ?? "yaml"}
        readOnly={props.readOnly ?? false}
        lineNumbers
        folding
        indentGuides
        activeLine={!props.readOnly}
        softWrap={props.softWrap ?? false}
        tabSize={2}
        fontSize={props.fontSize ?? (platform.desktop ? 13 : 12)}
        lineHeight={props.lineHeight ?? (platform.desktop ? 20 : 18)}
        scrollBeyondLastLine={false}
        search={props.searchQuery?.trim() ? { query: props.searchQuery.trim() } : null}
        onChange={({ value }) => props.onChange?.(value)}
        class="flex-1 min-h-0"
      />
    </View>
  );
}