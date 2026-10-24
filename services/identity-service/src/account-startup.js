"use strict";
function accountStartupStep(user = {}) {
  if (user.must_change_password === true) return 'password';
  if (!user.account_setup_required) return null;
  if (!user.recovery_verified_email || user.recovery_verified_email !== user.email) return 'email';
  if (!user.profile_completed_at || !String(user.full_name || '').trim() || !String(user.phone || '').trim()) return 'profile';
  return null;
}
module.exports={accountStartupStep};
