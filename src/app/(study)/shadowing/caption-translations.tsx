import { Fragment } from 'react';
import type { FuriganaPart } from './auto-meta-model.ts';
import type { ClipSegment } from './clip-model.ts';

export function renderFuriganaParts(parts: readonly FuriganaPart[]) {
  return parts.map((part, index) => part.reading
    ? <ruby key={index}>{part.text}<rt>{part.reading}</rt></ruby>
    : <Fragment key={index}>{part.text}</Fragment>);
}

export function MachineViLabel() {
  return <small className="source-label">Dịch máy</small>;
}

export function CaptionTranslations({ line, mode, inList = false }: {
  line: ClipSegment;
  mode: string;
  inList?: boolean;
}) {
  if (mode === 'off') return inList ? null : <p>Đã ẩn phụ đề</p>;
  const Text = inList ? 'span' : 'p';
  return (
    <>
      {(mode === 'both' || mode === 'vi') && (
        <Text lang="vi">
          {line.vi ?? (inList ? null : 'Chưa có bản dịch Việt.')}
          {line.vi && line.method === 'machine' && <MachineViLabel />}
        </Text>
      )}
      {line.en && <Text lang="en">{line.en}</Text>}
    </>
  );
}
