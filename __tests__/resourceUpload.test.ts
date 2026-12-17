import { readFileSync } from 'fs';
import { join } from 'path';
import { resolveResourceMimeType, validateResourceInput } from '@/lib/resourceUpload';

describe('resource upload mime resolution', () => {
  it('accepts picker mime aliases', () => {
    expect(resolveResourceMimeType('image/jpg')).toBe('image/jpeg');
    expect(resolveResourceMimeType('application/x-pdf')).toBe('application/pdf');
  });

  it('falls back to the file name when the picker gives no mime', () => {
    expect(resolveResourceMimeType(null, 'notes.pdf')).toBe('application/pdf');
    expect(resolveResourceMimeType('', 'photo.JPG')).toBe('image/jpeg');
    expect(resolveResourceMimeType(undefined, 'scan.png')).toBe('image/png');
  });

  it('rejects unsupported files', () => {
    expect(resolveResourceMimeType('text/html', 'page.html')).toBeNull();
    expect(validateResourceInput({ title: 'Good title', mimeType: null, fileName: 'a.docx' }).ok).toBe(false);
  });

  it('validate returns the resolved mime type', () => {
    const checked = validateResourceInput({ title: 'Calm notes', mimeType: null, fileName: 'notes.pdf' });
    expect(checked.ok).toBe(true);
    if (checked.ok) expect(checked.mimeType).toBe('application/pdf');
  });
});

describe('admin overview and student home labels', () => {
  const overview = readFileSync(join(__dirname, '..', 'components/admin/AdminOverview.tsx'), 'utf8');
  const studentHome = readFileSync(
    join(__dirname, '..', 'src/features/student/screens/StudentHomeScreen.tsx'), 'utf8');

  it('overview has no Announcements button (bell stays in admin home)', () => {
    expect(overview).not.toContain("label: 'Announcements'");
    expect(overview).not.toContain('onOpenAnnouncements');
  });

  it('overview has no Community posts or Messages button', () => {
    expect(overview).not.toContain('Community posts');
    expect(overview).not.toContain('onOpenMessages');
    expect(overview).not.toContain('Open messages');
    expect(overview).not.toContain('onOpenSupport');
    expect(overview).toContain('Learning Support');
  });

  it('recent bookings start small with show more/less', () => {
    expect(overview).toContain('visible.slice(0, 5)');
    expect(overview).toContain('Show more');
    expect(overview).toContain('Show less');
  });

  it('student home second button says CALM Support', () => {
    expect(studentHome).toContain('label="CALM Support"');
    expect(studentHome).toContain("router.push('/student/student-calm')");
  });
});
