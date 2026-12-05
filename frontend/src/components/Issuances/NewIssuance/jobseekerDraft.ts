const text = (value: string | undefined | null) => (value ?? "").trim()

/**
 * The `jobseeker` section sent to the API for the First-Time Jobseeker form.
 *
 * Educational attainment may still be empty: whatever else was typed (Course,
 * JobStart "Yes", the witness designation) is kept on the draft and comes back
 * when it is reopened. The server refuses to issue until it is chosen. Nothing
 * typed, or only the starting values, sends no section.
 */
export function jobseekerSection(details: Record<string, unknown>) {
  const attainment = text(details.educationalAttainment as string)
  const course = text(details.course as string)
  const designation = text(details.witnessDesignation as string)
  const jobstart = Boolean(details.isJobstartBeneficiary)
  const typed =
    attainment || (course && course !== "N/A") || designation || jobstart
  if (!typed) return null
  return {
    educational_attainment: attainment,
    course: course || "N/A",
    is_jobstart_beneficiary: jobstart,
    witness_designation: designation || null,
  }
}
