import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsNotEmpty, IsString, Matches, MaxLength, ValidateIf } from 'class-validator';

const isDefined = (_: unknown, value: unknown) => value !== undefined;

export class CreateWorklogProcessDto {
  @ApiProperty({ description: '공정 코드 (영문 소문자로 시작, 생성 후 변경 불가)' })
  @Matches(/^[a-z][a-z0-9_-]*$/, { message: '공정 코드는 영문 소문자로 시작하고 영문 소문자, 숫자, _, -만 사용할 수 있습니다.' })
  @MaxLength(50)
  code: string;

  @ApiProperty({ description: '공정명' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name: string;

  @ApiPropertyOptional({ description: '표시 순서' })
  @ValidateIf(isDefined)
  @IsInt()
  displayOrder?: number;
}

export class UpdateWorklogProcessDto {
  @ApiPropertyOptional({ description: '공정명' })
  @ValidateIf(isDefined)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name?: string;

  @ApiPropertyOptional({ description: '표시 순서' })
  @ValidateIf(isDefined)
  @IsInt()
  displayOrder?: number;
}
