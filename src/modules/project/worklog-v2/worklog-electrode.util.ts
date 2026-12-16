import { Worklog } from '../../../common/entities/worklog-template/worklog.entity';

/** 음/양극을 판단하는 LOT 필드. 반복 블록 LOT는 첫 번째 블록을 본다. 없는 공정은 생산 LOT를 본다. */
const BLOCK_LOT_KEYS: Record<string, string> = { coating: 'coatingLot', press: 'pressLot', slitting: 'slittingLot' };

function firstBlockValue(data: Record<string, unknown>, key: string): unknown {
  for (const value of Object.values(data ?? {})) {
    const first: unknown = Array.isArray(value) ? value[0] : null;
    if (first && typeof first === 'object' && key in first) return (first as Record<string, unknown>)[key];
  }
  return null;
}

/** 기존 작업일지와 같은 규칙: LOT의 5번째 글자가 C면 양극, A면 음극 */
export function getElectrodeType(worklog: Worklog): '양극' | '음극' | null {
  const key = BLOCK_LOT_KEYS[worklog.processCode];
  const lot = key ? firstBlockValue(worklog.data, key) : worklog.productionLot;
  if (typeof lot !== 'string') return null;
  const ch = lot.charAt(4).toUpperCase();
  if (ch === 'C') return '양극';
  return ch === 'A' ? '음극' : null;
}
