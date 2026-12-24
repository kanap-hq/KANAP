import { IsBoolean, IsEmail, IsIn, IsOptional, IsString, IsUUID, Length, MaxLength, ValidateIf } from 'class-validator';
import { SupplierContactRole } from '../supplier-contact.entity';

class ContactFieldsDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  first_name?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  last_name?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  job_title?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  phone?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  mobile?: string | null;

  @IsOptional()
  @IsString()
  @Length(2, 2)
  country?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;

  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @IsOptional()
  @IsUUID()
  supplier_id?: string | null;

  @IsOptional()
  @IsIn(Object.values(SupplierContactRole))
  supplier_role?: SupplierContactRole | null;
}

export class ContactCreateDto extends ContactFieldsDto {
  @IsString()
  @IsEmail()
  @MaxLength(320)
  email!: string;
}

/** An update holds the fields it changes: the email, a contact's key, may be absent but never emptied. */
export class ContactUpdateDto extends ContactFieldsDto {
  @ValidateIf((_body, value) => value !== undefined)
  @IsString()
  @IsEmail()
  @MaxLength(320)
  email?: string;
}
