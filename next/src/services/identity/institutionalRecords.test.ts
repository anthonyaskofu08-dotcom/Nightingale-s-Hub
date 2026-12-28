import { describe, expect, it } from 'vitest';
import { parseInstitutionRegister } from './institutionalRecords';

function csvFile(contents: string, name = 'register.csv') {
  return new File([contents], name, { type: 'text/csv' });
}

describe('institution register parsing', () => {
  it('maps supported CSV headers and preserves quoted commas', async () => {
    const rows = await parseInstitutionRegister(csvFile('Full Name,Admission Number,Programme,Academic Level,Year of Study,Official Email,Official Phone\n"Amina, Wanjiku",ADM-17,Diploma in Nursing,Year 2,2,amina@example.org,+254712345678'), 'student');
    expect(rows).toEqual([{ accountType: 'student', fullName: 'Amina, Wanjiku', identifier: 'ADM-17', programme: 'Diploma in Nursing', academicLevel: 'Year 2', yearOfStudy: '2', officialEmail: 'amina@example.org', officialPhone: '+254712345678' }]);
  });

  it('rejects a row with a missing institutional identifier', async () => {
    await expect(parseInstitutionRegister(csvFile('Full Name,Admission Number\nAmina,'), 'student')).rejects.toThrow(/name and an ADM number or Tutor ID/i);
  });

  it('accepts a phone-only official contact for student activation', async () => {
    const rows = await parseInstitutionRegister(csvFile('Name,ADM,Official Phone\nAmina,ADM-1,0712345678'), 'student');
    expect(rows[0].officialPhone).toBe('0712345678');
  });

  it('requires an official email or phone for each student row', async () => {
    await expect(parseInstitutionRegister(csvFile('Name,ADM\nAmina,ADM-1'), 'student')).rejects.toThrow(/official email address or phone number/i);
  });

  it('rejects duplicate identifiers in a single file', async () => {
    await expect(parseInstitutionRegister(csvFile('Name,ADM,Official Email\nAmina,ADM-1,amina@example.org\nBrian,adm-1,brian@example.org'), 'student')).rejects.toThrow(/duplicate identifier/i);
  });

  it('normalizes spacing, hyphens and compatibility characters when checking duplicates', async () => {
    await expect(parseInstitutionRegister(csvFile('Name,ADM,Official Email\nAmina,ADM-12,amina@example.org\nBrian,ＡＤＭ １２,brian@example.org'), 'student')).rejects.toThrow(/duplicate identifier/i);
  });

  it('does not claim that PDF registers were processed', async () => {
    await expect(parseInstitutionRegister(csvFile('not a spreadsheet', 'register.pdf'), 'student')).rejects.toThrow(/PDF and scanned-register extraction is not enabled/i);
  });
});
