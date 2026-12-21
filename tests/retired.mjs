// Retired names. Revision 12 renamed and removed columns, stages, list values and Settings keys; revision 22 folded
// Offers, Applications, Documents, Emails and Activities into Jobs and dropped FilterRules, Workflow, Guide and Lists
// (Config replaces Lists and Workflow). Neither the template nor the docs may still use them; only README
// "Upgrading your sheet" and the PLAN (live-sheet migration steps) may name them.
// mail_send came back in revision 13 as a Logs operation for approved sends.
// Plain words that are still in use elsewhere (outcome, details, revision, approved, component, priority) are left out.
export const RETIRED_NAMES = [
  // columns renamed or removed
  "review_status", "filter_result", "offer_status", "rejection_reasons", "stage_id", "submission_method", "submission_target",
  "storage_url", "generated_at", "gmail_message_id", "gmail_thread_id", "display_name", "allowed_next_stages", "assigned_agent",
  "result_url", "approved_at", "approval_required", "submission_attempted_at", "submission_operation_id", "source_document_id",
  "fact_validation", "file_hash", "approved_by", "send_operation_id", "duration_seconds", "records_read", "records_skipped",
  "duration_ms", "visibility", "retry_policy", "entry_actions", "exit_actions", "reminder_days", "data_type", "editable_by",
  "application_outcome",
  // Workflow stages and list values
  "needs_review", "followup", "Shortlisted", "verify_offer", "prepare_documents", "webhook", "sheet_write",
  // Settings keys
  "auto_submit", "require_send_approval", "require_submission_approval",
];

// Revision 22: IDs and Settings keys of the merged tabs. PLAN may name them (migration steps), see docs.test.mjs.
export const RETIRED_NAMES_REV22 = ["application_id", "document_id", "email_id", "first_run_all_offers", "min_match_score", "min_prepare_score", "min_submit_score"];

// Revision 22 tabs. Common words ("Offers" is a Jobs filter view, "applications" a role), so they are checked as tab
// names, as Tab.column or Tab! references, and as "<Tab> tab", not as plain words.
export const RETIRED_TABS = ["Offers", "Applications", "Documents", "Emails", "Activities", "FilterRules", "Workflow", "Guide", "Lists"];

// Columns dropped in revision 22 whose names are plain words: checked against headers only.
export const RETIRED_COLUMNS = ["description", "duration_ms", "duration_seconds", "application_id", "document_id", "email_id"];

// Settings keys removed from the template.
export const RETIRED_SETTINGS = ["use_signed_in_browser", "auto_submit", "require_send_approval", "require_submission_approval",
  "first_run_all_offers", "min_match_score", "min_prepare_score", "min_submit_score"];

/** Retired names that occur as whole words in text. */
export const retiredIn = (text, names = RETIRED_NAMES) => names.filter((n) => new RegExp(`\\b${n}\\b`).test(text));

/** Retired tabs referred to as tabs in text (Tab.column, Tab!A1, "Tab tab"). */
export const retiredTabsIn = (text) => RETIRED_TABS.filter((t) => new RegExp(`\\b${t}(\\.[a-z_]+\\b|!| tab\\b)`).test(text));
