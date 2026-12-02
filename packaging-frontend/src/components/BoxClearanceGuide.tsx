import { useId } from 'react'
import { sixDirectionClearanceLabels as labels } from '../modules/clearanceLabels'
import { ClearanceBlock, deckFaces, polygon, project, tankFaces, type Point } from './ClearanceDiagramGeometry'

type BoxVariant = 'shell' | 'assembly' | 'board-box'
type Position = readonly [number, number]
type Dimension = {
  label: string; from: Point; to: Point; text: Position; leader?: Position; rulerX?: number
}

const box = { front: 0, back: 126, left: 0, right: 186 }
const cargo = { front: 22, back: 104, left: 26, right: 160 }
const boxTop = 176
const floorFaces = { front: '#d8c5ae', side: '#bea78d', top: '#f2e8dc', edge: '#8c7662' }
const partitionFaces = { front: '#d5aa7c', side: '#b78d68', top: '#f2dbc0', edge: '#8f6443' }

const guides = {
  shell: { title: '壳体纸箱预留距离三维示意图', caption: '壳体紧密排列。六向预留从整组壳体的外包络量到对应的纸箱内壁。' },
  assembly: { title: '总成纸箱预留距离三维示意图', caption: '每箱一件总成。六向预留从总成外包络量到对应的纸箱内壁。' },
  'board-box': { title: '围板箱安装余量与净空三维示意图', caption: '顶部净空从顶部缓冲上表面量到顶盖内侧。竖向隔板安装间隙沿隔板跨度在两端分别预留。' },
}

function BoxInterior({ boardBox }: { boardBox: boolean }) {
  const { front, back, left, right } = box
  return <>
    <ClearanceBlock footprint={box} bottom={boardBox ? -12 : -5} top={0} faces={boardBox ? deckFaces : floorFaces} />
    <g fill="#eadbca" fillOpacity=".35" stroke="#9a8d80" strokeWidth="1.25" strokeLinejoin="round">
      <polygon points={polygon([front, left, 0], [back, left, 0], [back, left, boxTop], [front, left, boxTop])} />
      <polygon points={polygon([back, left, 0], [back, right, 0], [back, right, boxTop], [back, left, boxTop])} />
    </g>
    <g fill="none" stroke="#8298a9" strokeWidth="1.25" strokeDasharray="5 5">
      <polygon points={polygon([front, left, boxTop], [back, left, boxTop], [back, right, boxTop], [front, right, boxTop])} />
      <polyline points={polygon([front, right, boxTop], [front, right, 0])} />
    </g>
  </>
}

function BoxDimension({ label, from, to, text, leader, rulerX, marker }: Dimension & { marker: string }) {
  const [x1, y1] = project(from)
  const [x2, y2] = project(to)
  return <g fill="#225c87">
    {leader && <line x1={leader[0]} y1={leader[1]} x2={(x1 + x2) / 2} y2={(y1 + y2) / 2} stroke="#225c87" strokeWidth="1.15" />}
    {rulerX !== undefined && <path d={`M${x1} ${y1}H${rulerX + 4}M${x2} ${y2}H${rulerX + 4}`} fill="none" stroke="#8096a5" strokeWidth="1.15" />}
    <line data-testid="clearance-dimension-arrow" x1={rulerX ?? x1} y1={y1} x2={rulerX ?? x2} y2={y2} stroke="#225c87" strokeWidth="1.7"
      markerStart={`url(#${marker})`} markerEnd={`url(#${marker})`} />
    <text x={text[0]} y={text[1]} fontSize="20" textAnchor={rulerX === undefined ? 'middle' : 'start'}>{label}</text>
  </g>
}

function CartonContents({ shell, marker }: { shell: boolean; marker: string }) {
  const bottom = 29
  const top = shell ? 118 : 134
  const contents = shell ? [{ ...cargo, right: 93 }, { ...cargo, left: 93 }] : [cargo]
  const dimensions: Dimension[] = [
    { label: labels.front, from: [0, 46, top], to: [cargo.front, 46, top], text: [79, 246], leader: [130, 235] },
    { label: labels.back, from: [cargo.back, 115, top], to: [box.back, 115, top], text: [345, 113], leader: [333, 123] },
    { label: labels.left, from: [71, 0, top], to: [71, cargo.left, top], text: [105, 127], leader: [125, 137] },
    { label: labels.right, from: [67, cargo.right, top], to: [67, box.right, top], text: [449, 258], leader: [382, 249] },
    { label: labels.top, from: [cargo.back, cargo.right, top], to: [cargo.back, cargo.right, boxTop], text: [417, shell ? 195 : 185], rulerX: 404 },
    { label: labels.bottom, from: [cargo.back, cargo.right, 0], to: [cargo.back, cargo.right, bottom], text: [411, 346], rulerX: 398 },
  ]
  return <>
    {contents.map(footprint => <ClearanceBlock key={footprint.left} footprint={footprint} bottom={bottom} top={top} faces={tankFaces} />)}
    {dimensions.map(dimension => <BoxDimension key={dimension.label} {...dimension} marker={marker} />)}
  </>
}

const partition = { front: 38, back: 88, left: 89, right: 97 }

function PartitionGapDetail({ marker }: { marker: string }) {
  const detail = { front: 60, back: 156, left: 24, right: 35 }
  const datum = cargo.front
  const height = 32
  const [x1, y1] = project([datum, detail.right, height + 26])
  const [x2, y2] = project([detail.front, detail.right, height + 26])
  const [, datumY] = project([datum, detail.right, 0])
  const [, panelY] = project([detail.front, detail.right, height])
  return <g>
    <line x1="20" y1="417" x2="540" y2="417" stroke="#cddce6" />
    <g transform="translate(-38 229) scale(.83)">
      <ClearanceBlock footprint={detail} bottom={0} top={height} faces={partitionFaces} />
      <polyline points={polygon([datum, 0, 0], [datum, 53, 0])} fill="none" stroke="#8298a9" strokeDasharray="5 4" strokeWidth="1.5" />
      <path d={`M${x1} ${datumY}V${y1 - 4}M${x2} ${panelY}V${y2 - 4}`} fill="none" stroke="#8096a5" strokeWidth="1.3" />
      <line data-testid="partition-installation-arrow" x1={x1} y1={y1} x2={x2} y2={y2} stroke="#a45124" strokeWidth="2.1"
        markerStart={`url(#${marker})`} markerEnd={`url(#${marker})`} />
    </g>
    <text x="227" y="464" fill="#96441e" fontSize="19" fontWeight="650">竖向隔板安装间隙</text>
    <text x="227" y="492" fill="#405e72" fontSize="16">从箱壁余量内沿量到隔板端部</text>
  </g>
}

function BoardBoxContents({ marker, spacingMarker }: { marker: string; spacingMarker: string }) {
  const bays = [{ ...cargo, right: partition.left }, { ...cargo, left: partition.right }]
  const tankTop = 115
  const cushionTop = 127
  const dimensions: Dimension[] = [
    { label: '长向箱壁余量', from: [box.front, 46, cushionTop], to: [cargo.front, 46, cushionTop], text: [106, 151], leader: [112, 162] },
    { label: '宽向箱壁余量', from: [73, box.left, cushionTop], to: [73, cargo.left, cushionTop], text: [282, 95], leader: [227, 108] },
    { label: '顶部净空', from: [99, 155, cushionTop], to: [99, 155, boxTop], text: [417, 185], rulerX: 404 },
  ]
  return <>
    {bays.map(bay => <ClearanceBlock key={bay.left} footprint={bay} bottom={0} top={11} faces={deckFaces} />)}
    <ClearanceBlock footprint={partition} bottom={0} top={tankTop} faces={partitionFaces} />
    {bays.map(bay => {
      const tank = { front: bay.front + 5, back: bay.back - 5, left: bay.left + 5, right: bay.right - 5 }
      return <g key={bay.left}>
        <ClearanceBlock footprint={tank} bottom={0} top={tankTop} faces={tankFaces} />
        <ClearanceBlock footprint={tank} bottom={tankTop} top={cushionTop} faces={floorFaces} />
      </g>
    })}
    <polygon points={polygon([cargo.front, cargo.left, cushionTop], [cargo.back, cargo.left, cushionTop],
      [cargo.back, cargo.right, cushionTop], [cargo.front, cargo.right, cushionTop])}
      fill="none" stroke="#8298a9" strokeWidth="1.2" strokeDasharray="4 4" />
    {dimensions.map(dimension => <BoxDimension key={dimension.label} {...dimension} marker={marker} />)}
    <PartitionGapDetail marker={spacingMarker} />
  </>
}

export function BoxClearanceGuide({ variant }: { variant: BoxVariant }) {
  const id = useId()
  const marker = `${id}-reserve`
  const spacingMarker = `${id}-spacing`
  const boardBox = variant === 'board-box'
  const { title, caption } = guides[variant]
  return <figure className="gap-guide" data-testid={boardBox ? 'board-box-clearance-guide' : 'six-direction-clearance-guide'} aria-describedby={`${id}-caption`}>
    <svg viewBox={boardBox ? '-10 52 582 486' : '-10 70 582 354'} role="img" aria-label={title}>
      <title>{title}</title>
      <defs>
        <marker id={marker} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
          <path fill="#225c87" d="M0 0 10 5 0 10z" />
        </marker>
        {boardBox && <marker id={spacingMarker} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
          <path fill="#a45124" d="M0 0 10 5 0 10z" />
        </marker>}
      </defs>
      <BoxInterior boardBox={boardBox} />
      {boardBox ? <BoardBoxContents marker={marker} spacingMarker={spacingMarker} /> : <CartonContents shell={variant === 'shell'} marker={marker} />}
    </svg>
    <figcaption id={`${id}-caption`}>{caption}</figcaption>
  </figure>
}
