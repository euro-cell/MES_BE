import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { WorklogFieldType } from '../../enums/worklog.enum';

const KEY_PATTERN = /^[a-zA-Z][a-zA-Z0-9_]*$/;
const KEY_MESSAGE = 'key는 영문으로 시작하고 영문, 숫자, _만 사용할 수 있습니다.';
/** null을 허용하지 않는 선택 속성에 사용 */
const isDefined = (_: unknown, value: unknown) => value !== undefined;

/** 생성과 수정에 공통인 선택 속성 */
class OptionalFieldAttributesDto {
  @ApiPropertyOptional({ description: '단위', nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  unit?: string | null;

  @ApiPropertyOptional({ description: '섹션 이름', nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  section?: string | null;

  @ApiPropertyOptional({ description: '표시 순서' })
  @ValidateIf(isDefined)
  @IsInt()
  displayOrder?: number;

  @ApiPropertyOptional({ description: '필수 입력 여부' })
  @ValidateIf(isDefined)
  @IsBoolean()
  required?: boolean;

  @ApiPropertyOptional({ description: '선택 항목 목록 (select 타입은 필수)', type: [String], nullable: true })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  options?: string[] | null;

  @ApiPropertyOptional({ description: '숨김 여부' })
  @ValidateIf(isDefined)
  @IsBoolean()
  isHidden?: boolean;
}

export class CreateWorklogFieldDto extends OptionalFieldAttributesDto {
  @ApiProperty({ description: '필드 key (공정 안에서 중복 불가, 생성 후 변경 불가)' })
  @Matches(KEY_PATTERN, { message: KEY_MESSAGE })
  @MaxLength(50)
  key: string;

  @ApiProperty({ description: '표시 이름' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  label: string;

  @ApiProperty({ description: '필드 타입', enum: WorklogFieldType })
  @IsEnum(WorklogFieldType)
  type: WorklogFieldType;

  @ApiPropertyOptional({ description: '반복 블록 key (생성 후 변경 불가)', nullable: true })
  @IsOptional()
  @IsString()
  groupKey?: string | null;
}

export class UpdateWorklogFieldDto extends OptionalFieldAttributesDto {
  @ApiPropertyOptional({ description: '변경 불가. 기존 값과 다르면 거부' })
  @IsOptional()
  @IsString()
  key?: string;

  @ApiPropertyOptional({ description: '변경 불가. 기존 값과 다르면 거부', nullable: true })
  @IsOptional()
  @IsString()
  groupKey?: string | null;

  @ApiPropertyOptional({ description: '표시 이름' })
  @ValidateIf(isDefined)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  label?: string;

  @ApiPropertyOptional({ description: '필드 타입', enum: WorklogFieldType })
  @ValidateIf(isDefined)
  @IsEnum(WorklogFieldType)
  type?: WorklogFieldType;
}

export class CreateWorklogFieldGroupDto {
  @ApiProperty({ description: '반복 블록 key (생성 후 변경 불가)' })
  @Matches(KEY_PATTERN, { message: KEY_MESSAGE })
  @MaxLength(50)
  key: string;

  @ApiProperty({ description: '표시 이름' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  label: string;

  @ApiProperty({ description: '최대 반복 횟수 (1~100)' })
  @IsInt()
  @Min(1)
  @Max(100)
  maxCount: number;

  @ApiPropertyOptional({ description: '표시 순서' })
  @ValidateIf(isDefined)
  @IsInt()
  displayOrder?: number;
}

export class UpdateWorklogFieldGroupDto {
  @ApiPropertyOptional({ description: '변경 불가. 기존 값과 다르면 거부' })
  @IsOptional()
  @IsString()
  key?: string;

  @ApiPropertyOptional({ description: '표시 이름' })
  @ValidateIf(isDefined)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  label?: string;

  @ApiPropertyOptional({ description: '최대 반복 횟수 (1~100)' })
  @ValidateIf(isDefined)
  @IsInt()
  @Min(1)
  @Max(100)
  maxCount?: number;

  @ApiPropertyOptional({ description: '표시 순서' })
  @ValidateIf(isDefined)
  @IsInt()
  displayOrder?: number;
}
