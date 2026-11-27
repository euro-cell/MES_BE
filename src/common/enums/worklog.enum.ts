export enum WorklogFieldType {
  TEXT = 'text',
  NUMBER = 'number',
  DATE = 'date',
  TIME = 'time',
  SELECT = 'select',
  CHECK = 'check',
  EQUIPMENT = 'equipment',
  MATERIAL_LOT = 'materialLot',
  PREV_PROCESS_LOT = 'prevProcessLot',
}

export enum WorklogTemplateStatus {
  DRAFT = 'draft',
  ACTIVE = 'active',
  RETIRED = 'retired',
}
