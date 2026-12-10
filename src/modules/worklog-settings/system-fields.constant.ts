import { WorklogFieldType } from '../../common/enums/worklog.enum';

/** 공정 이름은 생산 관리 화면의 공정명과 같게 영문으로 둔다. legacyName은 예전 한글 이름이다. */
export const DEFAULT_WORKLOG_PROCESSES = [
  { code: 'binder', name: 'Binder', legacyName: '바인더', displayOrder: 1 },
  { code: 'slurry', name: 'Slurry Mixing', legacyName: '슬러리', displayOrder: 2 },
  { code: 'coating', name: 'Coating', legacyName: '코팅', displayOrder: 3 },
  { code: 'press', name: 'Press', legacyName: '프레스', displayOrder: 4 },
  { code: 'slitting', name: 'Slitting', legacyName: '슬리팅', displayOrder: 5 },
  { code: 'winding', name: 'Winding', legacyName: '와인딩', displayOrder: 6 },
  { code: 'assembly', name: 'Assembly', legacyName: undefined, displayOrder: 7 },
];

export interface SystemFieldDefinition {
  key: string;
  label: string;
  type: WorklogFieldType;
  section: string;
  required: boolean;
}

const field = (key: string, label: string, section: string, type = WorklogFieldType.TEXT, required = false): SystemFieldDefinition => ({
  key,
  label,
  type,
  section,
  required,
});

/** WorklogBase 공통 컬럼과 projectNo */
export const COMMON_SYSTEM_FIELDS: SystemFieldDefinition[] = [
  field('manufactureDate', '제조 일자', '기본 정보', WorklogFieldType.DATE, true),
  // 입력받거나 저장하지 않는 읽기 전용 값. 작업일지의 프로젝트 이름을 사용한다.
  field('projectNo', '프로젝트 No.', '기본 정보'),
  field('worker', '작업자', '기본 정보', WorklogFieldType.TEXT, true),
  field('line', '라인명', '기본 정보', WorklogFieldType.TEXT, true),
  field('plant', '사용 설비명', '기본 정보', WorklogFieldType.EQUIPMENT),
  field('shift', 'Shift', '기본 정보', WorklogFieldType.TEXT, true),
  field('equipmentCheckResult', '설비 점검 결과', '설비 정보'),
  field('jigNumber', '사용 지그 No.', '설비 정보'),
  field('equipmentIssue', '설비 이상 유무', '설비 정보'),
  field('tempHumi', '공정 온도/습도', '환경 및 기타'),
  field('cleanCheck', '청결 상태 확인', '환경 및 기타'),
  field('safety', '안전 장비 유무', '환경 및 기타'),
  field('remark', '비고 / 특이사항', '비고'),
  field('writer', '작성', '결재'),
  field('reviewer', '검토', '결재'),
  field('approver', '승인', '결재'),
];

const PRODUCTION_LOT_FIELD = field('productionLot', '생산 LOT', '생산 정보', WorklogFieldType.TEXT, true);

/** 한 장에 LOT를 여러 개 적는 공정은 단일 생산 LOT 대신 반복 블록의 LOT 필드를 사용한다. */
const PROCESSES_WITHOUT_PRODUCTION_LOT = ['coating', 'press', 'slitting', 'winding', 'assembly'];

/** 공정별 추가 시스템 필드. LOT 추적용 키는 해당 공정 작업 단계에서 추가한다. */
const PROCESS_SYSTEM_FIELDS: Record<string, SystemFieldDefinition[]> = {};

export const getSystemFields = (processCode: string): SystemFieldDefinition[] => [
  ...COMMON_SYSTEM_FIELDS,
  ...(PROCESSES_WITHOUT_PRODUCTION_LOT.includes(processCode) ? [] : [PRODUCTION_LOT_FIELD]),
  ...(PROCESS_SYSTEM_FIELDS[processCode] ?? []),
];
