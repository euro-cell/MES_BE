import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayNotEmpty,
  IsArray,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

const CELL_PATTERN = /^[A-Za-z]{1,3}[1-9]\d{0,6}$/;
const CELL_MESSAGE = '셀 주소 형식이 올바르지 않습니다. (예: C7)';

export class UploadWorklogTemplateDto {
  @ApiPropertyOptional({ description: '버전 메모' })
  @IsOptional()
  @IsString()
  note?: string;
}

export class FirstBlockMappingDto {
  @ApiProperty({ description: '필드 key' })
  @IsString()
  @IsNotEmpty()
  fieldKey: string;

  @ApiProperty({ description: '시트 이름' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  sheet: string;

  @ApiProperty({ description: '셀 주소 (예: C7)' })
  @Matches(CELL_PATTERN, { message: CELL_MESSAGE })
  cell: string;
}

export class WorklogMappingDto extends FirstBlockMappingDto {
  @ApiPropertyOptional({ description: '반복 블록 순번(0부터). 반복 블록이 아니면 null', nullable: true })
  @IsOptional()
  @IsInt()
  @Min(0)
  repeatIndex?: number | null;
}

export class SaveWorklogMappingsDto {
  @ApiProperty({ description: '매칭 전체 목록 (기존 매칭을 대체)', type: [WorklogMappingDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => WorklogMappingDto)
  mappings: WorklogMappingDto[];
}

export class ExpandGroupMappingsDto {
  @ApiProperty({ description: '반복 블록 key' })
  @IsString()
  @IsNotEmpty()
  groupKey: string;

  @ApiProperty({ description: '첫 블록 매칭 목록', type: [FirstBlockMappingDto] })
  @IsArray()
  @ArrayNotEmpty()
  @ValidateNested({ each: true })
  @Type(() => FirstBlockMappingDto)
  mappings: FirstBlockMappingDto[];

  @ApiProperty({ description: '반복 횟수 (첫 블록 포함)' })
  @IsInt()
  @Min(1)
  repeatCount: number;

  @ApiProperty({ description: '블록 간 행 간격' })
  @IsInt()
  @Min(1)
  @Max(1000)
  rowOffset: number;
}
