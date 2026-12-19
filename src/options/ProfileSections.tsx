import { Button } from "../ui/components/Button";
import { CheckboxField, SelectField, TextField } from "../ui/components/FormField";
import { Panel } from "../ui/components/Panel";
import type { ReactNode } from "react";
import {
  createEducationRecord,
  createEmploymentRecord,
  createQualificationRecord,
  type Address,
  type EducationRecord,
  type EmploymentRecord,
  type PersonalProfile,
  type ProfileValidationIssue,
  type QualificationRecord,
} from "../profile/schema";

type ProfileChange = (update: (current: PersonalProfile) => PersonalProfile) => void;

interface SectionProps {
  profile: PersonalProfile;
  issues: ProfileValidationIssue[];
  onChange: ProfileChange;
}

function getError(issues: ProfileValidationIssue[], path: (string | number)[]): string | undefined {
  return issues.find(
    (issue) =>
      issue.path.length === path.length && issue.path.every((part, index) => part === path[index]),
  )?.message;
}

function SectionPanel({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <Panel>
      <div className="mb-5">
        <h2 className="text-base font-semibold text-slate-900">{title}</h2>
        <p className="mt-1 text-sm leading-5 text-slate-500">{description}</p>
      </div>
      {children}
    </Panel>
  );
}

function FieldGrid({ children }: { children: ReactNode }) {
  return <div className="grid gap-4 sm:grid-cols-2">{children}</div>;
}

function RecordPanel({
  title,
  onDelete,
  children,
}: {
  title: string;
  onDelete: () => void;
  children: ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h3 className="truncate text-sm font-semibold text-slate-800">{title}</h3>
        <Button
          aria-label={`Delete ${title}`}
          className="min-h-9 px-3 text-red-700 hover:bg-red-50 hover:text-red-800"
          onClick={onDelete}
          type="button"
          variant="quiet"
        >
          Delete
        </Button>
      </div>
      {children}
    </div>
  );
}

function EmptyRecords({
  title,
  description,
  onAdd,
  addLabel,
}: {
  title: string;
  description: string;
  onAdd: () => void;
  addLabel: string;
}) {
  return (
    <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-5 py-8 text-center">
      <p className="text-sm font-semibold text-slate-800">{title}</p>
      <p className="mx-auto mt-1 max-w-md text-sm leading-5 text-slate-500">{description}</p>
      <Button className="mt-4" onClick={onAdd} type="button" variant="secondary">
        <span aria-hidden="true">+</span>
        {addLabel}
      </Button>
    </div>
  );
}

export function PersonalSection({ profile, issues, onChange }: SectionProps) {
  const personal = profile.personal;
  const contact = profile.contact;

  function updatePersonal(key: keyof typeof personal, value: string) {
    onChange((current) => ({ ...current, personal: { ...current.personal, [key]: value } }));
  }

  function updateContact(key: keyof typeof contact, value: string) {
    onChange((current) => ({ ...current, contact: { ...current.contact, [key]: value } }));
  }

  return (
    <div className="space-y-5">
      <SectionPanel
        description="Add only the personal information you want to reuse. Sensitive fields are optional."
        title="Personal information"
      >
        <FieldGrid>
          <TextField
            label="Full name (English)"
            onChange={(value) => updatePersonal("fullNameEnglish", value)}
            value={personal.fullNameEnglish}
          />
          <TextField
            label="Full name (Bengali)"
            lang="bn"
            onChange={(value) => updatePersonal("fullNameBengali", value)}
            value={personal.fullNameBengali}
          />
          <TextField
            label="Father's name (English)"
            onChange={(value) => updatePersonal("fatherNameEnglish", value)}
            value={personal.fatherNameEnglish}
          />
          <TextField
            label="Father's name (Bengali)"
            lang="bn"
            onChange={(value) => updatePersonal("fatherNameBengali", value)}
            value={personal.fatherNameBengali}
          />
          <TextField
            label="Mother's name (English)"
            onChange={(value) => updatePersonal("motherNameEnglish", value)}
            value={personal.motherNameEnglish}
          />
          <TextField
            label="Mother's name (Bengali)"
            lang="bn"
            onChange={(value) => updatePersonal("motherNameBengali", value)}
            value={personal.motherNameBengali}
          />
          <TextField
            error={getError(issues, ["personal", "dateOfBirth"])}
            label="Date of birth"
            onChange={(value) => updatePersonal("dateOfBirth", value)}
            type="date"
            value={personal.dateOfBirth}
          />
          <TextField
            label="Gender"
            onChange={(value) => updatePersonal("gender", value)}
            value={personal.gender}
          />
          <TextField
            label="Religion"
            onChange={(value) => updatePersonal("religion", value)}
            value={personal.religion}
          />
          <TextField
            label="Nationality"
            onChange={(value) => updatePersonal("nationality", value)}
            value={personal.nationality}
          />
          <TextField
            label="Marital status"
            onChange={(value) => updatePersonal("maritalStatus", value)}
            value={personal.maritalStatus}
          />
          <TextField
            label="NID number"
            onChange={(value) => updatePersonal("nidNumber", value)}
            value={personal.nidNumber}
          />
          <TextField
            label="Birth registration number"
            onChange={(value) => updatePersonal("birthRegistrationNumber", value)}
            value={personal.birthRegistrationNumber}
          />
          <TextField
            label="Passport number"
            onChange={(value) => updatePersonal("passportNumber", value)}
            value={personal.passportNumber}
          />
        </FieldGrid>
      </SectionPanel>

      <SectionPanel
        description="Contact details stay in your local profile until you choose to use them."
        title="Contact information"
      >
        <FieldGrid>
          <TextField
            label="Mobile number"
            onChange={(value) => updateContact("mobileNumber", value)}
            type="tel"
            value={contact.mobileNumber}
          />
          <TextField
            label="Alternative mobile number"
            onChange={(value) => updateContact("alternativeMobileNumber", value)}
            type="tel"
            value={contact.alternativeMobileNumber}
          />
          <TextField
            error={getError(issues, ["contact", "emailAddress"])}
            label="Email address"
            onChange={(value) => updateContact("emailAddress", value)}
            type="email"
            value={contact.emailAddress}
          />
        </FieldGrid>
      </SectionPanel>
    </div>
  );
}

function AddressFields({
  address,
  disabled,
  onChange,
}: {
  address: Address;
  disabled?: boolean;
  onChange: (next: Address) => void;
}) {
  function field(key: keyof Address, label: string) {
    return (
      <TextField
        disabled={disabled}
        key={key}
        label={label}
        onChange={(value) => onChange({ ...address, [key]: value })}
        value={address[key]}
      />
    );
  }

  return (
    <FieldGrid>
      {field("careOf", "Care of")}
      {field("streetAddress", "Village / Road / House / Flat")}
      {field("district", "District")}
      {field("upazilaOrPoliceStation", "Upazila / Police Station")}
      {field("postOffice", "Post office")}
      {field("postCode", "Post code")}
    </FieldGrid>
  );
}

export function AddressSection({ profile, onChange }: SectionProps) {
  const addresses = profile.addresses;

  return (
    <div className="space-y-5">
      <SectionPanel
        description="Present and permanent addresses are saved independently."
        title="Present address"
      >
        <AddressFields
          address={addresses.present}
          onChange={(present) =>
            onChange((current) => ({
              ...current,
              addresses: { ...current.addresses, present },
            }))
          }
        />
      </SectionPanel>

      <SectionPanel
        description="When linked, the present address can be used as the permanent address without replacing the permanent values saved below."
        title="Permanent address"
      >
        <div className="mb-5">
          <CheckboxField
            checked={addresses.permanentSameAsPresent}
            hint="This is a relationship only. Your permanent address data remains saved and is restored if you turn this off."
            label="Same as Present Address"
            onChange={(permanentSameAsPresent) =>
              onChange((current) => ({
                ...current,
                addresses: { ...current.addresses, permanentSameAsPresent },
              }))
            }
          />
        </div>
        {addresses.permanentSameAsPresent && (
          <p className="mb-4 rounded-xl bg-teal-50 px-4 py-3 text-sm text-teal-800">
            Present address will be used when a form requests the permanent address. The fields below are retained.
          </p>
        )}
        <AddressFields
          address={addresses.permanent}
          disabled={addresses.permanentSameAsPresent}
          onChange={(permanent) =>
            onChange((current) => ({
              ...current,
              addresses: { ...current.addresses, permanent },
            }))
          }
        />
      </SectionPanel>
    </div>
  );
}

export function EducationSection({ profile, issues, onChange }: SectionProps) {
  function addRecord() {
    onChange((current) => ({
      ...current,
      education: [...current.education, createEducationRecord()],
    }));
  }

  function updateRecord(id: string, patch: Partial<EducationRecord>) {
    onChange((current) => ({
      ...current,
      education: current.education.map((record) =>
        record.id === id ? { ...record, ...patch } : record,
      ),
    }));
  }

  function deleteRecord(id: string) {
    onChange((current) => ({
      ...current,
      education: current.education.filter((record) => record.id !== id),
    }));
  }

  return (
    <SectionPanel
      description="Keep SSC, HSC, Graduation, Masters, and other education records together."
      title="Education records"
    >
      {profile.education.length === 0 ? (
        <EmptyRecords
          addLabel="Add education record"
          description="Add a record when you are ready. No education details are assumed."
          onAdd={addRecord}
          title="No education records yet"
        />
      ) : (
        <div className="space-y-4">
          {profile.education.map((record, index) => (
            <RecordPanel
              key={record.id}
              onDelete={() => deleteRecord(record.id)}
              title={record.examination || record.educationLevel || `Education record ${index + 1}`}
            >
              <FieldGrid>
                <TextField
                  label="Education level"
                  onChange={(value) => updateRecord(record.id, { educationLevel: value })}
                  value={record.educationLevel}
                />
                <TextField
                  label="Examination"
                  onChange={(value) => updateRecord(record.id, { examination: value })}
                  value={record.examination}
                />
                <TextField
                  label="Institution"
                  onChange={(value) => updateRecord(record.id, { institution: value })}
                  value={record.institution}
                />
                <TextField
                  label="Board or university"
                  onChange={(value) => updateRecord(record.id, { boardOrUniversity: value })}
                  value={record.boardOrUniversity}
                />
                <TextField
                  label="Group or subject"
                  onChange={(value) => updateRecord(record.id, { groupOrSubject: value })}
                  value={record.groupOrSubject}
                />
                <TextField
                  label="Roll number"
                  onChange={(value) => updateRecord(record.id, { rollNumber: value })}
                  value={record.rollNumber}
                />
                <TextField
                  label="Registration number"
                  onChange={(value) => updateRecord(record.id, { registrationNumber: value })}
                  value={record.registrationNumber}
                />
                <TextField
                  label="Result type"
                  onChange={(value) => updateRecord(record.id, { resultType: value })}
                  value={record.resultType}
                />
                <TextField
                  label="Result value"
                  onChange={(value) => updateRecord(record.id, { resultValue: value })}
                  value={record.resultValue}
                />
                <TextField
                  error={getError(issues, ["education", index, "passingYear"])}
                  label="Passing year"
                  max={2200}
                  min={1900}
                  onChange={(value) =>
                    updateRecord(record.id, {
                      passingYear: value === "" ? undefined : Number(value),
                    })
                  }
                  type="number"
                  value={record.passingYear?.toString() ?? ""}
                />
                <TextField
                  label="Course duration"
                  onChange={(value) => updateRecord(record.id, { courseDuration: value })}
                  value={record.courseDuration}
                />
              </FieldGrid>
            </RecordPanel>
          ))}
          <Button onClick={addRecord} type="button">
            <span aria-hidden="true">+</span>
            Add another education record
          </Button>
        </div>
      )}
    </SectionPanel>
  );
}

export function ExperienceSection({ profile, issues, onChange }: SectionProps) {
  function addRecord() {
    onChange((current) => ({
      ...current,
      employment: [...current.employment, createEmploymentRecord()],
    }));
  }

  function updateRecord(id: string, patch: Partial<EmploymentRecord>) {
    onChange((current) => ({
      ...current,
      employment: current.employment.map((record) =>
        record.id === id ? { ...record, ...patch } : record,
      ),
    }));
  }

  function deleteRecord(id: string) {
    onChange((current) => ({
      ...current,
      employment: current.employment.filter((record) => record.id !== id),
    }));
  }

  return (
    <SectionPanel
      description="Add one record for each role. Current employment does not require an end date."
      title="Employment experience"
    >
      {profile.employment.length === 0 ? (
        <EmptyRecords
          addLabel="Add employment record"
          description="Your experience section can remain empty until you add a record."
          onAdd={addRecord}
          title="No employment records yet"
        />
      ) : (
        <div className="space-y-4">
          {profile.employment.map((record, index) => (
            <RecordPanel
              key={record.id}
              onDelete={() => deleteRecord(record.id)}
              title={record.designation || record.organization || `Employment record ${index + 1}`}
            >
              <div className="space-y-4">
                <FieldGrid>
                  <TextField
                    label="Organization"
                    onChange={(value) => updateRecord(record.id, { organization: value })}
                    value={record.organization}
                  />
                  <TextField
                    label="Designation"
                    onChange={(value) => updateRecord(record.id, { designation: value })}
                    value={record.designation}
                  />
                  <TextField
                    label="Employment type"
                    onChange={(value) => updateRecord(record.id, { employmentType: value })}
                    value={record.employmentType}
                  />
                  <TextField
                    error={getError(issues, ["employment", index, "startDate"])}
                    label="Start date"
                    onChange={(value) => updateRecord(record.id, { startDate: value })}
                    type="date"
                    value={record.startDate}
                  />
                  <TextField
                    disabled={record.currentlyWorking === true}
                    error={getError(issues, ["employment", index, "endDate"])}
                    hint={
                      record.currentlyWorking === true
                        ? "Retained but not used while currently working."
                        : undefined
                    }
                    label="End date"
                    onChange={(value) => updateRecord(record.id, { endDate: value })}
                    type="date"
                    value={record.endDate}
                  />
                </FieldGrid>
                <SelectField
                  label="Currently working"
                  onChange={(value) =>
                    updateRecord(record.id, {
                      currentlyWorking: value === "" ? undefined : value === "yes",
                    })
                  }
                  options={[
                    { value: "yes", label: "Yes, currently working" },
                    { value: "no", label: "No, no longer working" },
                  ]}
                  value={
                    record.currentlyWorking === true
                      ? "yes"
                      : record.currentlyWorking === false
                        ? "no"
                        : ""
                  }
                />
                <TextField
                  label="Organization address"
                  onChange={(value) => updateRecord(record.id, { organizationAddress: value })}
                  value={record.organizationAddress}
                />
                <label className="block text-sm font-medium text-slate-700">
                  Job description
                  <textarea
                    className="mt-1.5 min-h-24 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
                    onChange={(event) =>
                      updateRecord(record.id, { jobDescription: event.currentTarget.value })
                    }
                    value={record.jobDescription}
                  />
                </label>
              </div>
            </RecordPanel>
          ))}
          <Button onClick={addRecord} type="button">
            <span aria-hidden="true">+</span>
            Add another employment record
          </Button>
        </div>
      )}
    </SectionPanel>
  );
}

export function QualificationsSection({ profile, issues, onChange }: SectionProps) {
  function addRecord() {
    onChange((current) => ({
      ...current,
      otherQualifications: [...current.otherQualifications, createQualificationRecord()],
    }));
  }

  function updateRecord(id: string, patch: Partial<QualificationRecord>) {
    onChange((current) => ({
      ...current,
      otherQualifications: current.otherQualifications.map((record) =>
        record.id === id ? { ...record, ...patch } : record,
      ),
    }));
  }

  function deleteRecord(id: string) {
    onChange((current) => ({
      ...current,
      otherQualifications: current.otherQualifications.filter((record) => record.id !== id),
    }));
  }

  return (
    <SectionPanel
      description="Store reusable qualifications that do not belong in the education or employment sections."
      title="Other qualifications"
    >
      {profile.otherQualifications.length === 0 ? (
        <EmptyRecords
          addLabel="Add qualification"
          description="Add a qualification when you have one to record."
          onAdd={addRecord}
          title="No other qualifications yet"
        />
      ) : (
        <div className="space-y-4">
          {profile.otherQualifications.map((record, index) => (
            <RecordPanel
              key={record.id}
              onDelete={() => deleteRecord(record.id)}
              title={record.title || `Qualification ${index + 1}`}
            >
              <div className="space-y-4">
                <FieldGrid>
                  <TextField
                    label="Qualification"
                    onChange={(value) => updateRecord(record.id, { title: value })}
                    value={record.title}
                  />
                  <TextField
                    label="Issuing organization"
                    onChange={(value) => updateRecord(record.id, { issuer: value })}
                    value={record.issuer}
                  />
                  <TextField
                    error={getError(issues, ["otherQualifications", index, "date"])}
                    label="Date"
                    onChange={(value) => updateRecord(record.id, { date: value })}
                    type="date"
                    value={record.date}
                  />
                </FieldGrid>
                <label className="block text-sm font-medium text-slate-700">
                  Details
                  <textarea
                    className="mt-1.5 min-h-24 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
                    onChange={(event) => updateRecord(record.id, { details: event.currentTarget.value })}
                    value={record.details}
                  />
                </label>
              </div>
            </RecordPanel>
          ))}
          <Button onClick={addRecord} type="button">
            <span aria-hidden="true">+</span>
            Add another qualification
          </Button>
        </div>
      )}
    </SectionPanel>
  );
}
