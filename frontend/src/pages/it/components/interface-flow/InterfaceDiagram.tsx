import React from 'react';
import { Box, ButtonBase, Stack } from '@mui/material';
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
  inputs: string[]; route: string; direct: boolean; steps?: string; mapping?: boolean; onRoute: () => void;
};

/** The same geometry accepts functional legs or instance occurrences. Keys
 * are local to each column, so the two ends of a direct may share an id. */
export default function InterfaceDiagram({ inputs, outputs }: { inputs: DiagramNode[]; outputs: DiagramOutput[] }) {
  const { t } = useTranslation('it');
  const [focus, setFocus] = React.useState<{ side: 'in' | 'out'; key: string }>();
  const related = (out: DiagramOutput) => !focus || (focus.side === 'out' ? out.id === focus.key : out.inputs.includes(focus.key));
  const events = (side: 'in' | 'out', key: string) => ({
    onMouseEnter: () => setFocus({ side, key }), onMouseLeave: () => setFocus(undefined),
    onFocus: () => setFocus({ side, key }), onBlur: () => setFocus(undefined),
  });
  const technical = inputs.some(n => n.action) || outputs.some(n => n.action);
  const row = technical ? 112 : 96;
  const align = (n: number) => technical ? (Math.max(inputs.length, outputs.length) - n) / 2 : 0;
  const inputY = (i: number) => (i + 0.5 + align(inputs.length)) * row;
  const outputY = (i: number) => (i + 0.5 + align(outputs.length)) * row;
  const height = row * Math.max(inputs.length, outputs.length);
  const positions = new Map(inputs.map((node, i) => [node.id, inputY(i)]));
  const style = (active: boolean) => ({
    position: 'absolute', transform: 'translateY(-50%)', fontSize: 13, textAlign: 'left', px: 1.5, py: 1,
    bgcolor: 'kanap.bg.primary', border: '1px solid', borderRadius: '8px',
    borderColor: active ? 'kanap.teal' : 'kanap.border.default',
    '&:focus-visible': { outline: '2px solid', outlineColor: 'kanap.teal', outlineOffset: 2 },
  } as const);
  const nodeButton = (node: DiagramNode, i: number, side: 'in' | 'out', active: boolean, description?: string) => (
    <Box key={side + node.id} sx={{ position: 'absolute', [side === 'in' ? 'left' : 'right']: 0,
      width: '29%', top: side === 'in' ? inputY(i) : outputY(i) }}>
    <ButtonBase onClick={node.onOpen} {...events(side, node.id)}
      aria-description={description}
      sx={{ ...style(active), left: 0, width: '100%', height: technical ? 94 : 75,
        justifyContent: 'space-between', gap: 0.5 }}>
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Stack direction="row" spacing={0.75} alignItems="center">
          <AppsOutlined sx={{ color: 'kanap.text.secondary', fontSize: 16 }} />
          <TextTooltip cutOnly title={node.name} sx={{ overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>{node.name}</TextTooltip>
        </Stack>
        {node.detail && <Box sx={{ fontSize: 12, color: 'kanap.text.secondary', mt: 0.5, overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>{node.detail}</Box>}
      </Box>
      <ChevronRight sx={{ fontSize: 16, color: 'kanap.text.tertiary' }} />
    </ButtonBase>
    {node.action && <Box sx={{ position: 'absolute', right: 0.75, top: 14 }}>{node.action}</Box>}
    </Box>
  );
  return (
    <Box role="region" aria-label={t(editor + 'diagram')} sx={theme => ({
      p: 2, overflowX: 'auto', border: '1px solid', borderColor: 'kanap.border.soft', borderRadius: '8px',
      backgroundImage: `radial-gradient(${theme.palette.kanap.border.soft} 1px, transparent 1px)`, backgroundSize: '16px 16px',
    })}>
      <Box sx={{ minWidth: 548 }}>
        <Stack direction="row" justifyContent="space-between" sx={{ fontSize: 12, color: 'kanap.text.secondary' }}>
          <span>{t(editor + 'inputs')}</span><span>{t(editor + 'outputs')}</span>
        </Stack>
        <Box sx={{ position: 'relative', height }}>
          <Box component="svg" aria-hidden="true" viewBox={`0 0 100 ${height}`} preserveAspectRatio="none"
            sx={{ width: '100%', height, position: 'absolute', color: 'kanap.text.tertiary' }}>
            {[...outputs].sort((a, b) => Number(related(a)) - Number(related(b))).map(out => {
              const y = outputY(outputs.indexOf(out));
              const active = !!focus && related(out);
              return <Box component="g" key={out.id} sx={{ color: active ? 'kanap.teal' : 'inherit' }}>
                {out.inputs.map(key => {
                  const from = positions.get(key);
                  if (from == null) return null;
                  const highlight = active && (focus.side === 'out' || focus.key === key);
                  return <path key={key} d={`M29 ${from} H32 C38 ${from} 37 ${y} 41 ${y} H50`} vectorEffect="non-scaling-stroke"
                    stroke="currentColor" opacity={focus && !highlight ? 0.22 : 1} strokeWidth={highlight ? 2 : 1.2} fill="none" />;
                })}
                <path d={`M50 ${y} H71 l-0.8 -4 m0.8 4 l-0.8 4`} vectorEffect="non-scaling-stroke"
                  stroke="currentColor" opacity={related(out) ? 1 : 0.22} strokeWidth={active ? 2 : 1.2} fill="none" />
              </Box>;
            })}
          </Box>
          {inputs.map((node, i) => nodeButton(node, i, 'in', !!focus && (focus.side === 'in'
            ? focus.key === node.id : outputs.some(o => related(o) && o.inputs.includes(node.id)))))}
          {outputs.map((out, i) => (
            <React.Fragment key={out.id}>
              <ButtonBase {...events('out', out.id)} onClick={out.onRoute}
                aria-label={out.route + ' · ' + out.name + (out.steps ? ' · ' + out.steps : '')}
                sx={{ ...style(!!focus && related(out)), left: '41%', width: '25%', top: outputY(i),
                  fontSize: 12, flexDirection: 'column', minHeight: 40, ...(out.direct ? { borderColor: 'transparent' } : {}) }}>
                <Stack direction="row" alignItems="center" spacing={0.5} sx={{ maxWidth: '100%' }}>
                  {!out.direct && <LayersOutlined sx={{ fontSize: 15, color: 'kanap.teal' }} />}
                  <Box component="span" sx={{ overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>{out.route}</Box>
                </Stack>
                {out.steps && <Box sx={{ color: out.mapping ? 'kanap.teal' : 'kanap.text.secondary', textDecoration: out.mapping ? 'underline' : undefined, maxWidth: '100%', overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>{out.steps}</Box>}
              </ButtonBase>
              {nodeButton(out, i, 'out', !!focus && related(out), [out.route, ...inputs.filter(n => out.inputs.includes(n.id)).map(n => n.name)].join(' · '))}
            </React.Fragment>
          ))}
        </Box>
      </Box>
    </Box>
  );
}
