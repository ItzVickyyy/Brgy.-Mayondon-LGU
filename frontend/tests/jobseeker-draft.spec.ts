import { expect, test } from "@playwright/test"
import { jobseekerSection } from "@/components/Issuances/NewIssuance/jobseekerDraft"

const blank = {
  educationalAttainment: "",
  course: "N/A",
  isJobstartBeneficiary: false,
  witnessDesignation: "",
}

test("nothing typed sends no Jobseeker section", () => {
  expect(jobseekerSection(blank)).toBeNull()
  expect(jobseekerSection({ ...blank, course: "  " })).toBeNull()
})

test("what was typed is kept while Educational attainment is empty", () => {
  expect(
    jobseekerSection({
      ...blank,
      course: " BS Biology ",
      isJobstartBeneficiary: true,
      witnessDesignation: "Barangay Kagawad",
    }),
  ).toEqual({
    educational_attainment: "",
    course: "BS Biology",
    is_jobstart_beneficiary: true,
    witness_designation: "Barangay Kagawad",
  })
  expect(jobseekerSection({ ...blank, witnessDesignation: "Kagawad" })).toEqual(
    {
      educational_attainment: "",
      course: "N/A",
      is_jobstart_beneficiary: false,
      witness_designation: "Kagawad",
    },
  )
})

test("a chosen Educational attainment is sent as before", () => {
  expect(
    jobseekerSection({ ...blank, educationalAttainment: " College Graduate " }),
  ).toEqual({
    educational_attainment: "College Graduate",
    course: "N/A",
    is_jobstart_beneficiary: false,
    witness_designation: null,
  })
})
