import { useState } from 'react';
import { Play, Square } from 'lucide-react';
import type { CombinedMode, PeriodicRunTargets, PeriodicMode, PeriodicView } from './balanceTypes';
import { periodicModeNames } from './balanceTypes';
import type { Project } from './types';
import { IssueList } from './BalanceConstraints';
import { Loading, PanelTitle } from './ui';

const options = [
  { id: 'MIN_STATIONS', name: periodicModeNames.MIN_STATIONS, description: '按目标站数合并相邻站，保持完整工艺段和当前人数。' },
  { id: 'MIN_STAFF', name: periodicModeNames.MIN_STAFF, description: '保持工序作业点，利用设备自动运行时间跨站调配人员。' },
  { id: 'COMBINED', name: '综合优化', description: '一起比较站数、人数和调整后的节拍。' },
  { id: 'BOTTLENECK', name: periodicModeNames.BOTTLENECK, description: '在瓶颈及相邻点位内调整，优先降低整线 CT。' },
] as const;
const combined: CombinedMode[] = ['STAFF_FIRST', 'STATIONS_FIRST', 'PARETO'];
type CountInputs = {stations?: string; staff?: string};

export function PeriodicSolve({ view, project, mode, target, busy, running, editable, onMode, onTarget, onStart,
  onCancel, showIssues }: {
  view: PeriodicView; project: Project; mode: PeriodicMode; target: string; busy: boolean; running: boolean; editable: boolean;
  onMode: (mode: PeriodicMode) => void; onTarget: (target: string) => void;
  onStart: (targets: PeriodicRunTargets) => void; onCancel: () => void;
  showIssues: boolean;
}) {
  const currentStations = Object.keys(view.station_groups).length;
  const operators = new Set(project.resources.filter(row => row.resource_type === 'OPERATOR').map(row => row.code));
  const currentStaff = new Set(project.assignments.flatMap(row =>
    (row.phases?.length ? row.phases : [row]).map(phase => phase.resource).filter(code => operators.has(code)))).size;
  const defaultStations = String(Math.max(1, Math.min(4, currentStations)));
  const defaultStaff = String(Math.max(Math.min(1, currentStaff), currentStaff - 1));
  const [stationTarget, setStationTarget] = useState<string | undefined>(defaultStations);
  const [staffTarget, setStaffTarget] = useState<string>();
  const [combinedTargets, setCombinedTargets] = useState<CountInputs>({});
  const [combinedMode, setCombinedMode] = useState<CombinedMode>('STAFF_FIRST');
  const [laborBalanceLimit, setLaborBalanceLimit] = useState('85');
  const activeOption = mode === 'MIN_STATIONS' || mode === 'MIN_STAFF' || mode === 'BOTTLENECK' ? mode : 'COMBINED';
  const targetStations = activeOption === 'MIN_STATIONS' ? stationTarget : activeOption === 'COMBINED' ? combinedTargets.stations : undefined;
  const targetStaff = activeOption === 'MIN_STAFF' ? staffTarget : activeOption === 'COMBINED' ? combinedTargets.staff : undefined;
  return <>
    <section className="panel">
      <PanelTitle title="选择优化目标"/>
      <form className="balance-template-editor periodic-solve-form stack" onSubmit={event => {
        event.preventDefault();
        onStart({
          target_stations: targetStations === undefined ? undefined : Number(targetStations),
          target_staff: targetStaff === undefined ? undefined : Number(targetStaff),
          max_labor_balance_pct: laborBalanceLimit,
        });
      }}>
        <fieldset className="stack" disabled={!editable || busy || running}>
          <div className="balance-strategies periodic-goals">
            {options.map(option => <label className="balance-radio" key={option.id}>
              <input type="radio" name="periodic-goal" aria-label={option.name}
                checked={activeOption === option.id} onChange={() => onMode(option.id === 'COMBINED' ? combinedMode : option.id)}/>
              <div><strong>{option.name}</strong><div className="small muted">{option.description}</div></div>
            </label>)}
          </div>
          <div className="form-grid periodic-parameters">
            {(activeOption === 'MIN_STATIONS' || activeOption === 'COMBINED') &&
              <CountSetting title="工作站数设置" label="目标工作站数" value={targetStations}
                min={1} max={currentStations} manualDefault={defaultStations}
                onChange={activeOption === 'MIN_STATIONS' ? setStationTarget :
                  stations => setCombinedTargets(previous => ({...previous, stations}))}/>}
            {(activeOption === 'MIN_STAFF' || activeOption === 'COMBINED') &&
              <CountSetting title="人员数量设置" label="目标人员数量" value={targetStaff}
                min={Math.min(1, currentStaff)} max={currentStaff} manualDefault={defaultStaff}
                onChange={activeOption === 'MIN_STAFF' ? setStaffTarget :
                  staff => setCombinedTargets(previous => ({...previous, staff}))}/>}
            {activeOption === 'COMBINED' && <label>综合优化策略<select value={mode} onChange={event => {
              const next = event.target.value as CombinedMode;
              setCombinedMode(next);
              onMode(next);
            }}>{combined.map(item => <option key={item} value={item}>{periodicModeNames[item].split(' · ')[1]}</option>)}</select></label>}
            <div className="periodic-count-setting">
              <label>本次目标 CT（秒 / 件）<input type="number" min=".001" step=".001" placeholder={project.target_ct}
                value={target} onChange={event => onTarget(event.target.value)}/></label>
              <label>人工线平衡率上限（%）<input type="number" required min="0.01" max="100" step="0.01"
                value={laborBalanceLimit} onChange={event => setLaborBalanceLimit(event.target.value)}/></label>
            </div>
          </div>
        </fieldset>
        <div className="actions">
          <button className="button primary" disabled={!editable || busy || running || !project.assignments.length}>
            <Play size={16}/> 开始优化
          </button>
          {running && <button type="button" className="button secondary" disabled={!editable || busy}
            onClick={onCancel}><Square size={15}/> 取消求解</button>}
          {running && <Loading>正在求解并检查连续生产排程…</Loading>}
        </div>
      </form>
    </section>
    {showIssues && Boolean(view.issues.length) && <IssueList issues={view.issues}/>}
  </>;
}

function CountSetting({ title, label, value, min, max, manualDefault, onChange }: {
  title: string; label: string; value?: string; min: number; max: number; manualDefault: string;
  onChange: (value?: string) => void;
}) {
  return <div className="periodic-count-setting">
    <label>{title}<select value={value === undefined ? 'automatic' : 'manual'}
      onChange={event => onChange(event.target.value === 'automatic' ? undefined : manualDefault)}>
      <option value="automatic">自动求解</option>
      <option value="manual">手动指定</option>
    </select></label>
    {value !== undefined && <label>{label}
      <input type="number" required min={min} max={max} step={1} value={value}
        onChange={event => onChange(event.target.value)}/>
    </label>}
  </div>;
}

