/// <reference types="jest" />
/* 메모리 저장소(FakeDb)와 목 객체는 타입을 느슨하게 둔다. */
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access */
/* eslint-disable @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument, @typescript-eslint/require-await */
import { BadRequestException } from '@nestjs/common';
import { Readable } from 'stream';
import * as ExcelJS from 'exceljs';
import { WorklogProcess } from '../../common/entities/worklog-template/worklog-process.entity';
import { WorklogField } from '../../common/entities/worklog-template/worklog-field.entity';
import { WorklogFieldGroup } from '../../common/entities/worklog-template/worklog-field-group.entity';
import { WorklogTemplate } from '../../common/entities/worklog-template/worklog-template.entity';
import { WorklogTemplateMapping } from '../../common/entities/worklog-template/worklog-template-mapping.entity';
import { WorklogTemplateStatus } from '../../common/enums/worklog.enum';
import { WorklogTemplateService } from './worklog-template.service';
import { WorklogMappingService } from './worklog-mapping.service';
import { expandGroupMappings, validateMappings } from './worklog-mapping.util';
import { readWorkbookSheets } from './worklog-sheet.util';
import { ProcessTemplateService } from '../process-template/process-template.service';
import { ensureSystemFields } from './system-fields.seeder';
import { ensureDefaultFields } from './default-fields.seeder';
import { DEFAULT_PROCESS_FIELDS } from './default-fields.constant';
import { getSystemFields } from './system-fields.constant';

/** 서비스가 사용하는 범위만 구현한 메모리 저장소 */
class FakeDb {
  private nextId = 100;
  private tables = new Map<unknown, any[]>();

  seed(entity: unknown, rows: object[]) {
    this.tables.set(
      entity,
      rows.map((row) => ({ ...row })),
    );
  }

  rows(entity: unknown): any[] {
    if (!this.tables.has(entity)) this.tables.set(entity, []);
    return this.tables.get(entity)!;
  }

  private match(row: any, where: Record<string, any> = {}) {
    return Object.entries(where).every(([key, value]) =>
      // In() 연산자
      value && typeof value === 'object' ? value.value.includes(row[key]) : row[key] === value,
    );
  }

  manager = {
    find: async (entity: unknown, options: any = {}) => this.rows(entity).filter((r) => this.match(r, options.where)),
    findOne: async (entity: unknown, options: any) => {
      const found = this.rows(entity).filter((r) => this.match(r, options.where));
      if (options.order?.version === 'DESC') found.sort((a, b) => b.version - a.version);
      return found[0] ?? null;
    },
    create: (entity: unknown, data: object) => ({ ...data, __entity: entity }),
    save: async (input: any) => {
      for (const item of Array.isArray(input) ? input : [input]) {
        if (!item.__entity) continue; // 조회한 객체는 이미 저장소의 참조
        const { __entity, ...data } = item;
        item.id = this.nextId++;
        this.rows(__entity).push({ ...data, id: item.id });
      }
      return input;
    },
    update: async (entity: unknown, where: object, patch: object) => {
      this.rows(entity)
        .filter((r) => this.match(r, where as any))
        .forEach((r) => Object.assign(r, patch));
    },
    delete: async (entity: unknown, where: object) => {
      this.tables.set(
        entity,
        this.rows(entity).filter((r) => !this.match(r, where as any)),
      );
    },
  };

  repo(entity: unknown): any {
    return {
      find: (options: any) => this.manager.find(entity, options),
      findOne: (options: any) => this.manager.findOne(entity, options),
      count: async (options: any) => (await this.manager.find(entity, options)).length,
    };
  }

  dataSource: any = { transaction: (work: (manager: any) => unknown) => work(this.manager) };
}

async function buildWorkbook(): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('바인더');
  sheet.getCell('A1').value = '제목';
  sheet.getCell('B2').value = { formula: 'C2*2', result: 4 };
  sheet.getCell('C2').value = 2;
  sheet.mergeCells('D3:E4');
  sheet.getCell('F10').value = '끝';
  sheet.getColumn(1).width = 20;
  sheet.getRow(1).height = 30;
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

const systemFields = [
  { id: 1, processCode: 'binder', key: 'worker', label: '작업자', isSystem: true, groupKey: null },
  { id: 2, processCode: 'binder', key: 'productionLot', label: '생산 LOT', isSystem: true, groupKey: null },
];

const validMappings = [
  { fieldKey: 'worker', sheet: '바인더', cell: 'A2', repeatIndex: null },
  { fieldKey: 'productionLot', sheet: '바인더', cell: 'D3', repeatIndex: null },
];

let buffer: Buffer;
beforeAll(async () => {
  buffer = await buildWorkbook();
});

function createTemplateService(db: FakeDb) {
  const rustfs = {
    uploadFile: jest.fn(async () => ({ key: 'worklog-templates/binder/file.xlsx', originalName: 'binder.xlsx' })),
    getStream: jest.fn(async () => Readable.from([buffer])),
    delete: jest.fn(),
  };
  const service = new WorklogTemplateService(
    db.repo(WorklogProcess),
    db.repo(WorklogTemplate),
    db.repo(WorklogTemplate),
    db.dataSource,
    rustfs as any,
  );
  return { service, rustfs };
}

function createDb(templates: object[] = [], mappings: object[] = []) {
  const db = new FakeDb();
  db.seed(WorklogProcess, [{ id: 1, code: 'binder' }]);
  db.seed(WorklogField, systemFields);
  db.seed(WorklogTemplate, templates);
  db.seed(WorklogTemplateMapping, mappings);
  return db;
}

const template = (id: number, version: number, status: WorklogTemplateStatus, processCode = 'binder') => ({
  id,
  processCode,
  version,
  status,
  fileKey: `key-${id}`,
});

const file = () => ({ originalname: 'binder.xlsx', buffer }) as Express.Multer.File;

describe('양식 업로드', () => {
  it('첫 버전은 1이고 매칭이 없다', async () => {
    const db = createDb();
    const created = await createTemplateService(db).service.upload('binder', file(), undefined, '홍길동');

    expect(created).toMatchObject({ version: 1, status: WorklogTemplateStatus.DRAFT, createdBy: '홍길동' });
    expect(db.rows(WorklogTemplateMapping)).toHaveLength(0);
  });

  it('버전은 같은 공정의 최대값 + 1', async () => {
    const db = createDb([
      template(1, 1, WorklogTemplateStatus.RETIRED),
      template(2, 3, WorklogTemplateStatus.DRAFT),
      template(3, 9, WorklogTemplateStatus.ACTIVE, 'press'),
    ]);

    const created = await createTemplateService(db).service.upload('binder', file(), '메모', null);

    expect(created.version).toBe(4);
  });

  it('active 버전의 매칭을 복사하고 원본은 유지한다', async () => {
    const db = createDb(
      [template(1, 1, WorklogTemplateStatus.ACTIVE), template(2, 2, WorklogTemplateStatus.DRAFT)],
      [
        { id: 1, templateId: 1, fieldKey: 'worker', sheet: '바인더', cell: 'A2', repeatIndex: null },
        { id: 2, templateId: 1, fieldKey: 'materialLot', sheet: '바인더', cell: 'A5', repeatIndex: 1 },
        { id: 3, templateId: 2, fieldKey: 'worker', sheet: '바인더', cell: 'F9', repeatIndex: null },
      ],
    );

    const created = await createTemplateService(db).service.upload('binder', file(), undefined, null);

    const copied = db.rows(WorklogTemplateMapping).filter((m) => m.templateId === created.id);
    expect(copied.map((m) => [m.fieldKey, m.cell, m.repeatIndex])).toEqual([
      ['worker', 'A2', null],
      ['materialLot', 'A5', 1],
    ]);
    expect(db.rows(WorklogTemplateMapping)).toHaveLength(5);
  });

  it('읽을 수 없는 파일은 저장하지 않는다', async () => {
    const { service, rustfs } = createTemplateService(createDb());
    const broken = { originalname: 'a.xlsx', buffer: Buffer.from('not excel') } as Express.Multer.File;

    await expect(service.upload('binder', broken, undefined, null)).rejects.toThrow('엑셀 파일을 읽을 수 없습니다.');
    await expect(service.upload('binder', { ...broken, originalname: 'a.xls' }, undefined, null)).rejects.toThrow('xlsx 파일만');
    expect(rustfs.uploadFile).not.toHaveBeenCalled();
  });

  it('DB 저장에 실패하면 업로드한 파일을 지운다', async () => {
    const db = createDb();
    db.dataSource.transaction = () => Promise.reject(new Error('db'));
    const { service, rustfs } = createTemplateService(db);

    await expect(service.upload('binder', file(), undefined, null)).rejects.toThrow('db');
    expect(rustfs.delete).toHaveBeenCalledWith('worklog-templates/binder/file.xlsx');
  });
});

describe('미리보기 파싱', () => {
  it('셀, 수식, 병합, 크기를 반환한다', async () => {
    const [sheet] = await readWorkbookSheets(buffer);

    expect(sheet).toMatchObject({ name: '바인더', rows: 10, cols: 6, merges: ['D3:E4'] });
    expect(sheet.cells).toContainEqual({ address: 'B2', value: 4, isFormula: true });
    expect(sheet.cells).toContainEqual({ address: 'C2', value: 2, isFormula: false });
    expect(sheet.colWidths).toHaveLength(6);
    expect(sheet.colWidths[0]).toBe(20);
    expect(sheet.rowHeights).toHaveLength(10);
    expect(sheet.rowHeights[0]).toBe(30);
  });
});

describe('미리보기 서식', () => {
  it('채우기, 글꼴, 정렬, 테두리를 반환한다', async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('서식');
    sheet.getCell('A1').value = '제목';
    sheet.getCell('A1').style = {
      fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFF00' } },
      font: { bold: true, size: 20 },
      alignment: { horizontal: 'center', vertical: 'middle' },
    };
    sheet.getCell('C3').border = { top: { style: 'thin', color: { argb: 'FFFF0000' } } };

    const [parsed] = await readWorkbookSheets(Buffer.from(await workbook.xlsx.writeBuffer()));

    expect(parsed.cells.find((c) => c.address === 'A1')?.style).toEqual({
      bg: '#FFFF00',
      bold: true,
      fontSize: 20,
      align: 'center',
      valign: 'middle',
    });
    expect(parsed.cells.find((c) => c.address === 'C3')).toMatchObject({ value: null, style: { border: { top: '1px solid #FF0000' } } });
  });
});

describe('활성화 검증', () => {
  const validate = async (mappings: typeof validMappings) => validateMappings(mappings, systemFields, await readWorkbookSheets(buffer));
  const withExtra = (cell: string, sheet = '바인더') => [...validMappings, { fieldKey: 'viscosity', sheet, cell, repeatIndex: null }];

  it('문제가 없으면 사유가 없다', async () => {
    expect(await validate(validMappings)).toEqual([]);
  });

  it.each([
    ['시스템 필드 누락', [validMappings[0]], '시스템 필드가 매칭되지 않았습니다: 생산 LOT'],
    ['중복 셀', withExtra('a2'), '한 셀에 중복 매칭되었습니다: 바인더!A2 (worker, viscosity)'],
    ['수식 셀', withExtra('B2'), '수식 셀에는 매칭할 수 없습니다: 바인더!B2'],
    ['없는 시트', withExtra('A3', '없음'), '존재하지 않는 시트입니다: 없음'],
    ['범위 밖 셀', withExtra('Z99'), '시트의 사용 범위를 벗어났습니다.'],
    ['병합 하위 칸', withExtra('E4'), '병합 영역 D3:E4의 첫 칸에 매칭해야 합니다.'],
  ])('%s', async (_, mappings, expected) => {
    const errors = await validate(mappings);

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain(expected);
  });

  it('성공하면 기존 active를 retired로 바꾼다', async () => {
    const db = createDb(
      [
        template(1, 1, WorklogTemplateStatus.ACTIVE),
        template(2, 2, WorklogTemplateStatus.DRAFT),
        template(3, 1, WorklogTemplateStatus.ACTIVE, 'press'),
      ],
      validMappings.map((m) => ({ ...m, templateId: 2 })),
    );

    const activated = await createTemplateService(db).service.activate(2);

    expect(activated.activatedAt).toBeInstanceOf(Date);
    expect(db.rows(WorklogTemplate).map((t) => t.status)).toEqual(['retired', 'active', 'active']);
  });

  it('실패하면 사유 목록을 반환하고 상태를 바꾸지 않는다', async () => {
    const db = createDb([template(1, 1, WorklogTemplateStatus.ACTIVE), template(2, 2, WorklogTemplateStatus.DRAFT)]);

    const error = await createTemplateService(db)
      .service.activate(2)
      .catch((e: BadRequestException) => e);

    expect(error).toBeInstanceOf(BadRequestException);
    expect((error as BadRequestException).getResponse()).toMatchObject({ errors: expect.any(Array) });
    expect(db.rows(WorklogTemplate).map((t) => t.status)).toEqual(['active', 'draft']);
  });

  it('draft가 아니면 거부한다', async () => {
    const db = createDb([template(1, 1, WorklogTemplateStatus.RETIRED)]);

    await expect(createTemplateService(db).service.activate(1)).rejects.toThrow('draft');
  });
});

describe('반복 블록 확장', () => {
  const firstBlock = [
    { fieldKey: 'materialName', sheet: '바인더', cell: 'A12' },
    { fieldKey: 'materialLot', sheet: '바인더', cell: 'e12' },
  ];

  it('행 간격만큼 내려 repeatIndex별 매핑을 만든다', () => {
    expect(expandGroupMappings(firstBlock, 3, 2).map((m) => [m.fieldKey, m.cell, m.repeatIndex])).toEqual([
      ['materialName', 'A12', 0],
      ['materialLot', 'E12', 0],
      ['materialName', 'A14', 1],
      ['materialLot', 'E14', 1],
      ['materialName', 'A16', 2],
      ['materialLot', 'E16', 2],
    ]);
  });

  it('두 글자 열 주소를 유지한다', () => {
    expect(expandGroupMappings([{ fieldKey: 'a', sheet: 's', cell: 'AZ9' }], 2, 1)[1].cell).toBe('AZ10');
  });

  const createMappingDb = (status = WorklogTemplateStatus.DRAFT) => {
    const db = createDb(
      [template(1, 1, status)],
      [
        { id: 1, templateId: 1, fieldKey: 'worker', sheet: '바인더', cell: 'A2', repeatIndex: null },
        { id: 2, templateId: 1, fieldKey: 'materialName', sheet: '바인더', cell: 'F1', repeatIndex: 0 },
      ],
    );
    db.seed(WorklogFieldGroup, [{ id: 1, processCode: 'binder', key: 'materials', maxCount: 3 }]);
    db.seed(WorklogField, [
      ...systemFields,
      { id: 3, processCode: 'binder', key: 'materialName', groupKey: 'materials' },
      { id: 4, processCode: 'binder', key: 'materialLot', groupKey: 'materials' },
    ]);
    const service = new WorklogMappingService(db.repo(WorklogTemplate), db.repo(WorklogTemplateMapping), db.dataSource);
    return { db, service };
  };
  const dto = { groupKey: 'materials', mappings: firstBlock, repeatCount: 2, rowOffset: 1 };

  it('해당 블록의 매칭만 교체한다', async () => {
    const { service } = createMappingDb();

    const result = await service.expandGroup(1, dto);

    expect(result.map((m) => m.cell)).toEqual(['A2', 'A12', 'E12', 'A13', 'E13']);
  });

  it('maxCount 초과, 다른 필드, draft 아닌 버전은 거부한다', async () => {
    const { service } = createMappingDb();

    await expect(service.expandGroup(1, { ...dto, repeatCount: 4 })).rejects.toThrow('최대 3회');
    await expect(service.expandGroup(1, { ...dto, mappings: [{ ...firstBlock[0], fieldKey: 'worker' }] })).rejects.toThrow(
      '속하지 않는 필드',
    );
    await expect(createMappingDb(WorklogTemplateStatus.ACTIVE).service.expandGroup(1, dto)).rejects.toThrow('draft');
  });

  it('일괄 저장은 repeatIndex를 검사하고 전체를 교체한다', async () => {
    const { service } = createMappingDb();
    const groupMapping = { fieldKey: 'materialName', sheet: '바인더', cell: 'a5' };

    await expect(service.replace(1, { mappings: [groupMapping] })).rejects.toThrow('repeatIndex');
    await expect(service.replace(1, { mappings: [{ ...groupMapping, repeatIndex: 3 }] })).rejects.toThrow('repeatIndex');
    await expect(service.replace(1, { mappings: [{ ...groupMapping, fieldKey: 'none' }] })).rejects.toThrow('존재하지 않는 필드');

    const result = await service.replace(1, { mappings: [{ ...groupMapping, repeatIndex: 2 }] });
    expect(result.map((m) => [m.cell, m.repeatIndex])).toEqual([['A5', 2]]);
  });
});

describe('공정 템플릿 processCodes 유지', () => {
  it('생략하면 기존 값 유지, null이면 해제', async () => {
    const stored = {
      id: 1,
      items: [
        { group: 'Electrode', name: '슬러리 믹싱', processCodes: ['binder', 'slurry'] },
        { group: 'Electrode', name: '코팅', processCodes: ['coating'] },
      ],
    };
    const repo: any = { findOne: async () => stored, save: async (value: unknown) => value };
    const service = new ProcessTemplateService(repo, {} as any);

    const result: any = await service.update(1, {
      items: [
        { group: 'Electrode', name: '슬러리 믹싱', types: [], order: 1 },
        { group: 'Electrode', name: '코팅', types: [], order: 2, processCodes: null },
        { group: 'Electrode', name: '신규', types: [], order: 3 },
      ],
    });

    expect(result.items.map((item: any) => item.processCodes)).toEqual([['binder', 'slurry'], null, null]);
  });
});

describe('공정별 시스템 필드', () => {
  const run = async (processCode: string, existing: object[]) => {
    const added: any[] = [];
    const removed: any[] = [];
    const repo: any = {
      find: async () => existing,
      create: (rows: unknown) => rows,
      save: async (rows: any[]) => added.push(...rows),
      remove: async (rows: any[]) => removed.push(...rows),
    };
    await ensureSystemFields(repo, processCode);
    return { added: added.map((f) => f.key), removed: removed.map((f) => f.key) };
  };

  it.each(['coating', 'press', 'slitting', 'winding'])('%s는 단일 생산 LOT를 만들지 않고 기존 것은 삭제한다', async (processCode) => {
    const result = await run(processCode, [
      { key: 'productionLot', isSystem: true },
      { key: 'coatingLot', isSystem: false },
    ]);

    expect(result.added).not.toContain('productionLot');
    expect(result.removed).toEqual(['productionLot']);
  });

  it('바인더는 생산 LOT를 유지한다', async () => {
    expect((await run('binder', [])).added).toContain('productionLot');
  });
});

describe('공정별 기본 필드', () => {
  it.each(Object.entries(DEFAULT_PROCESS_FIELDS))('%s의 key는 겹치지 않고 블록이 정의되어 있다', (processCode, { groups, fields }) => {
    const keys = [...getSystemFields(processCode), ...fields, ...groups].map((item) => item.key);
    expect(new Set(keys).size).toBe(keys.length);

    const groupKeys = groups.map((g) => g.key);
    expect(fields.filter((f) => f.groupKey && !groupKeys.includes(f.groupKey))).toEqual([]);
  });

  const createRepo = (rows: any[]): any => ({
    find: async () => rows,
    create: (items: unknown) => items,
    save: async (items: any[]) => rows.push(...items),
  });

  it('없는 것만 추가하고 이미 있는 필드는 바꾸지 않는다', async () => {
    const fields = [{ key: 'viscosity', label: '바꾼 이름' }];
    const groups: any[] = [];

    await ensureDefaultFields(createRepo(fields), createRepo(groups), 'binder');
    await ensureDefaultFields(createRepo(fields), createRepo(groups), 'binder');

    const defaults = DEFAULT_PROCESS_FIELDS.binder;
    expect(fields).toHaveLength(defaults.fields.length);
    expect(fields[0].label).toBe('바꾼 이름');
    expect(groups).toHaveLength(defaults.groups.length);
  });

  it('블록 key를 필드가 사용 중이면 그 블록과 하위 필드는 추가하지 않는다', async () => {
    const fields: any[] = [{ key: 'materials' }];
    const groups: any[] = [];

    await ensureDefaultFields(createRepo(fields), createRepo(groups), 'binder');

    expect(groups.map((g) => g.key)).not.toContain('materials');
    expect(fields.filter((f) => f.groupKey === 'materials')).toEqual([]);
  });
});
