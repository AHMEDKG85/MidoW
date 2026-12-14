/** جهاز فتح لينك متابعة (ومش جهاز المحل) ميدخلش على صفحات المحل لو عدّل العنوان. */
export function isBlockedCustomerDevice(surface: string, pathname: string): boolean {
  try {
    const admin = localStorage.getItem('mido_admin_device') === '1';
    if (surface === 'tracking') {
      if (!admin) localStorage.setItem('mido_customer_device', '1');
      return false;
    }
    // صاحب المحل يفك القفل بفتح /admin
    const adminPath = /^\/(admin|ops|manage)(\/|$)/.test(pathname);
    if (!admin && !adminPath && localStorage.getItem('mido_customer_device') === '1') return true;
    localStorage.setItem('mido_admin_device', '1');
  } catch {
    // التخزين غير متاح
  }
  return false;
}
