import React from 'react';
import { Box, ButtonBase, IconButton, Stack } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import ChevronRight from '@mui/icons-material/ChevronRight';
import LayersOutlined from '@mui/icons-material/LayersOutlined';
import AppsOutlined from '@mui/icons-material/AppsOutlined';
import { useTranslation } from 'react-i18next';
import TextTooltip from '../../../../components/workspace/TextTooltip';
import { editor } from './flow';

export type DiagramNode = {
  id: string; name: string; detail?: React.ReactNode; action?: React.ReactNode; onOpen: () => void;
};
export type DiagramOutput = DiagramNode & {
  inputs: string[]; route: string; steps?: string; onRoute: () => void;
  /** Consecutive outputs with the same key share one box. */
  box?: string;
  /** The box is a job, not a middleware. */
  direct?: boolean;
  /** Buttons at the foot of the box, over it: a button cannot hold another. */
  boxActions?: React.ReactNode;
};
const cutSx = { overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' } as const;

/** The "+" next to the title of a column, the same in the Flow and Instances tabs. */
export function ColumnAdd({ label, of, onClick }: { label: string; of?: string; onClick: () => void }) {
  return (
    <TextTooltip asChild title={label}>
      <IconButton size="small" aria-label={[label, of].filter(Boolean).join(' · ')} onClick={onClick}>
        <AddIcon sx={{ fontSize: 16 }} />
      </IconButton>
    </TextTooltip>
  );
}

/** The same geometry accepts functional legs or instance occurrences. Keys
 * are local to each column, so the two ends of a direct may share an id. */
export default function InterfaceDiagram({ inputs, outputs, bare, addInput, addOutput }: {
  inputs: DiagramNode[]; outputs: DiagramOutput[];
  /** Inside a card that already draws the frame. */
  bare?: boolean;
  /** Buttons next to the title of a column, to add a card to it. */
  addInput?: React.ReactNode; addOutput?: React.ReactNode;
}) {
  const { t } = useTranslation('it');
  const [focus, setFocus] = React.useState<{ side: 'in' | 'box' | 'out'; key: string }>();
  const boxOf = (out: DiagramOutput) => out.box ?? out.id;
  const related = (out: DiagramOutput) => !focus || (focus.side === 'in' ? out.inputs.includes(focus.key)
    : focus.key === (focus.side === 'box' ? boxOf(out) : out.id));
  const active = (out: DiagramOutput) => !!focus && related(out);
  const events = (side: 'in' | 'box' | 'out', key: string) => ({
    onMouseEnter: () => setFocus({ side, key }), onMouseLeave: () => setFocus(undefined),
    onFocus: () => setFocus({ side, key }), onBlur: () => setFocus(undefined),
  });
  const technical = inputs.some(n => n.action) || outputs.some(n => n.action);
  const row = technical ? 112 : 96;
  // Inputs and outputs linked together take their own band of rows, and are centred in it.
  const bands: Array<{ inputs: DiagramNode[]; outputs: DiagramOutput[] }> = inputs.map(node => ({ inputs: [node], outputs: [] }));
  for (const out of outputs) {
    const [band, ...joined] = bands.filter(b => b.inputs.some(n => out.inputs.includes(n.id)));
    if (!band) { bands.push({ inputs: [], outputs: [out] }); continue; }
    for (const other of joined) {
      band.inputs.push(...other.inputs);
      band.outputs.push(...other.outputs);
      bands.splice(bands.indexOf(other), 1);
    }
    band.outputs.push(out);
  }
  const inputY = new Map<string, number>();
  const outputY = new Map<string, number>();
  let rows = 0;
  for (const band of bands) {
    const size = Math.max(band.inputs.length, band.outputs.length);
    const place = (nodes: DiagramNode[], at: Map<string, number>) =>
      nodes.forEach((n, i) => at.set(n.id, (rows + (size - nodes.length) / 2 + i + 0.5) * row));
    place(band.inputs, inputY);
    place(band.outputs, outputY);
    rows += size;
  }
  const height = rows * row;
  const boxes = new Map<string, DiagramOutput[]>();
  for (const out of bands.flatMap(b => b.outputs)) boxes.set(boxOf(out), [...(boxes.get(boxOf(out)) ?? []), out]);
  const boxY = (outs: DiagramOutput[]) => (outputY.get(outs[0].id)! + outputY.get(outs[outs.length - 1].id)!) / 2;
  const lines = [...boxes].flatMap(([key, outs]) => {
    const y = boxY(outs);
    return [
      ...outs[0].inputs.flatMap(id => {
        const from = inputY.get(id);
        return from == null ? [] : [{ key: key + ' in ' + id, on: outs.some(active) && (focus?.side !== 'in' || focus.key === id),
          d: `M29 ${from} H32 C38 ${from} 37 ${y} 41 ${y} H50` }];
      }),
      ...outs.map(out => {
        const to = outputY.get(out.id)!;
        return { key: key + ' out ' + out.id, on: active(out), d: `M50 ${y} H66 C69 ${y} 67 ${to} 70 ${to} H71 l-0.8 -4 m0.8 4 l-0.8 4` };
      }),
    ];
  });
  const style = (lit: boolean) => ({
    position: 'absolute', transform: 'translateY(-50%)', fontSize: 13, textAlign: 'left', px: 1.5, py: 1,
    bgcolor: 'kanap.bg.primary', border: '1px solid', borderRadius: '8px',
    borderColor: lit ? 'kanap.teal' : 'kanap.border.default',
    '&:focus-visible': { outline: '2px solid', outlineColor: 'kanap.teal', outlineOffset: 2 },
  } as const);
  const nodeButton = (node: DiagramNode, side: 'in' | 'out', lit: boolean, description?: string) => (
    <Box key={side + node.id} sx={{ position: 'absolute', [side === 'in' ? 'left' : 'right']: 0,
      width: '29%', top: (side === 'in' ? inputY : outputY).get(node.id) }}>
    <ButtonBase onClick={node.onOpen} {...events(side, node.id)}
      aria-description={description}
      sx={{ ...style(lit), left: 0, width: '100%', height: technical ? 94 : 75,
        justifyContent: 'space-between', gap: 0.5 }}>
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Stack direction="row" spacing={0.75} alignItems="center">
          <AppsOutlined sx={{ color: 'kanap.text.secondary', fontSize: 16 }} />
          <TextTooltip cutOnly title={node.name} sx={cutSx}>{node.name}</TextTooltip>
        </Stack>
        {node.detail && <Box sx={{ fontSize: 12, color: 'kanap.text.secondary', mt: 0.5, ...cutSx }}>{node.detail}</Box>}
      </Box>
      <ChevronRight sx={{ fontSize: 16, color: 'kanap.text.tertiary' }} />
    </ButtonBase>
    {node.action && <Box sx={{ position: 'absolute', right: 0.75, top: 14 }}>{node.action}</Box>}
    </Box>
  );
  return (
    <Box role="region" aria-label={t(editor + 'diagram')} sx={theme => ({
      p: 2, overflowX: 'auto', ...(bare ? {} : { border: '1px solid', borderColor: 'kanap.border.soft', borderRadius: '8px' }),
      backgroundImage: `radial-gradient(${theme.palette.kanap.border.soft} 1px, transparent 1px)`, backgroundSize: '16px 16px',
    })}>
      <Box sx={{ minWidth: 548 }}>
        <Stack direction="row" justifyContent="space-between" sx={{ fontSize: 12, color: 'kanap.text.secondary' }}>
          {([['inputs', addInput], ['outputs', addOutput]] as const).map(([title, add]) => (
            <Stack key={title} direction="row" alignItems="center" gap={0.25} sx={{ minHeight: 26 }}>{t(editor + title)}{add}</Stack>
          ))}
        </Stack>
        <Box sx={{ position: 'relative', height }}>
          <Box component="svg" aria-hidden="true" viewBox={`0 0 100 ${height}`} preserveAspectRatio="none"
            sx={{ width: '100%', height, position: 'absolute', color: 'kanap.text.tertiary' }}>
            {lines.sort((a, b) => Number(a.on) - Number(b.on)).map(({ key, d, on }) => (
              <Box component="g" key={key} sx={{ color: on ? 'kanap.teal' : 'inherit' }}>
                <path d={d} vectorEffect="non-scaling-stroke" stroke="currentColor" fill="none"
                  opacity={focus && !on ? 0.22 : 1} strokeWidth={on ? 2 : 1.2} />
              </Box>
            ))}
          </Box>
          {bands.flatMap(b => b.inputs).map(node => nodeButton(node, 'in', !!focus && (focus.side === 'in'
            ? focus.key === node.id : outputs.some(o => related(o) && o.inputs.includes(node.id)))))}
          {[...boxes].map(([key, outs]) => {
            const { route, steps, direct, boxActions, onRoute } = outs[0];
            return (
              <React.Fragment key={key}>
                <Box {...events('box', key)} sx={{ position: 'absolute', left: '41%', width: '25%', top: boxY(outs), transform: 'translateY(-50%)' }}>
                <ButtonBase onClick={onRoute}
                  aria-label={[route, outs.map(o => o.name).join(', '), steps].filter(Boolean).join(' · ')}
                  sx={{ ...style(outs.some(active)), position: 'static', transform: 'none', width: '100%',
                    fontSize: 12, flexDirection: 'column', minHeight: 40, pb: boxActions ? 4 : 1 }}>
                  <Stack direction="row" alignItems="center" spacing={0.5} sx={{ maxWidth: '100%' }}>
                    {!direct && <LayersOutlined sx={{ fontSize: 15, color: 'kanap.teal' }} />}
                    <TextTooltip cutOnly title={route} sx={cutSx}>{route}</TextTooltip>
                  </Stack>
                  {steps && <TextTooltip cutOnly title={steps} sx={{ color: 'kanap.text.secondary', maxWidth: '100%', ...cutSx }}>{steps}</TextTooltip>}
                </ButtonBase>
                {/* In the corner, as on the cards: the middle of the box opens its window. */}
                {boxActions && <Stack direction="row" sx={{ position: 'absolute', right: 6, bottom: 2 }}>{boxActions}</Stack>}
                </Box>
                {outs.map(out => nodeButton(out, 'out', active(out),
                  [route, ...inputs.filter(n => out.inputs.includes(n.id)).map(n => n.name)].join(' · ')))}
              </React.Fragment>
            );
          })}
        </Box>
      </Box>
    </Box>
  );
}
