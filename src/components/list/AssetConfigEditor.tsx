"use client";

import type { AssetConfig, FieldConfig } from "./assetConfig";

function Toggle({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className={`w-9 h-5 rounded-full transition-colors relative flex-shrink-0 ${
        on ? "bg-nice-black" : "bg-gray-200"
      }`}
    >
      <div
        className={`w-4 h-4 bg-white rounded-full absolute top-0.5 transition-transform ${
          on ? "translate-x-4" : "translate-x-0.5"
        }`}
      />
    </button>
  );
}

function FieldToggle({ label, field, onToggle, onRequiredToggle }: { label: string; field: FieldConfig; onToggle: () => void; onRequiredToggle: () => void }) {
  return (
    <div className="flex items-center justify-between py-1.5">
      <span className={`text-xs ${field.enabled ? "text-gray-500" : "text-gray-300"}`}>{label}</span>
      <div className="flex items-center gap-2.5">
        {field.enabled && (
          <label className="flex items-center gap-1 cursor-pointer">
            <input
              type="checkbox"
              checked={field.required}
              onChange={onRequiredToggle}
              className="rounded w-3 h-3"
            />
            <span className="text-[10px] text-gray-400">Req</span>
          </label>
        )}
        <button
          type="button"
          onClick={onToggle}
          className={`w-7 h-4 rounded-full transition-colors relative flex-shrink-0 ${
            field.enabled ? "bg-nice-black" : "bg-gray-200"
          }`}
        >
          <div
            className={`w-3 h-3 bg-white rounded-full absolute top-0.5 transition-transform ${
              field.enabled ? "translate-x-3" : "translate-x-0.5"
            }`}
          />
        </button>
      </div>
    </div>
  );
}

export function AssetConfigEditor({
  config,
  onChange,
}: {
  config: AssetConfig;
  onChange: (config: AssetConfig) => void;
}) {
  return (
    <div className="border-t border-nice-border pt-4 space-y-4">
      {/* About You fields */}
      <div>
        <h3 className="text-sm font-medium text-gray-700 mb-3">About You fields</h3>
        <div className="p-3 rounded-lg border border-nice-border space-y-1">
          <p className="text-xs text-gray-400 mb-2">Name and email are always required</p>
          <FieldToggle
            label="Phone"
            field={config.about.fields.phone}
            onToggle={() => onChange({ ...config, about: { ...config.about, fields: { ...config.about.fields, phone: { ...config.about.fields.phone, enabled: !config.about.fields.phone.enabled } } } })}
            onRequiredToggle={() => onChange({ ...config, about: { ...config.about, fields: { ...config.about.fields, phone: { ...config.about.fields.phone, required: !config.about.fields.phone.required } } } })}
          />
          <FieldToggle
            label="Instagram"
            field={config.about.fields.instagram}
            onToggle={() => onChange({ ...config, about: { ...config.about, fields: { ...config.about.fields, instagram: { ...config.about.fields.instagram, enabled: !config.about.fields.instagram.enabled } } } })}
            onRequiredToggle={() => onChange({ ...config, about: { ...config.about, fields: { ...config.about.fields, instagram: { ...config.about.fields.instagram, required: !config.about.fields.instagram.required } } } })}
          />
          <FieldToggle
            label="Date of birth"
            field={config.about.fields.date_of_birth}
            onToggle={() => onChange({ ...config, about: { ...config.about, fields: { ...config.about.fields, date_of_birth: { ...config.about.fields.date_of_birth, enabled: !config.about.fields.date_of_birth.enabled } } } })}
            onRequiredToggle={() => onChange({ ...config, about: { ...config.about, fields: { ...config.about.fields, date_of_birth: { ...config.about.fields.date_of_birth, required: !config.about.fields.date_of_birth.required } } } })}
          />
          <FieldToggle
            label="Gender"
            field={config.about.fields.gender}
            onToggle={() => onChange({ ...config, about: { ...config.about, fields: { ...config.about.fields, gender: { ...config.about.fields.gender, enabled: !config.about.fields.gender.enabled } } } })}
            onRequiredToggle={() => onChange({ ...config, about: { ...config.about, fields: { ...config.about.fields, gender: { ...config.about.fields.gender, required: !config.about.fields.gender.required } } } })}
          />
        </div>
      </div>

      {/* Measurements */}
      <div>
        <h3 className="text-sm font-medium text-gray-700 mb-3">Form sections</h3>
        <div className="space-y-3">
          <div className="p-3 rounded-lg border border-nice-border">
            <div className="flex items-center gap-2">
              <Toggle
                on={config.measurements.enabled}
                onToggle={() => onChange({ ...config, measurements: { ...config.measurements, enabled: !config.measurements.enabled } })}
              />
              <span className="text-sm font-medium">Measurements</span>
            </div>
            {config.measurements.enabled && (
              <div className="mt-2 pl-11 space-y-1">
                <FieldToggle
                  label="Height"
                  field={config.measurements.fields.height_cm}
                  onToggle={() => onChange({ ...config, measurements: { ...config.measurements, fields: { ...config.measurements.fields, height_cm: { ...config.measurements.fields.height_cm, enabled: !config.measurements.fields.height_cm.enabled } } } })}
                  onRequiredToggle={() => onChange({ ...config, measurements: { ...config.measurements, fields: { ...config.measurements.fields, height_cm: { ...config.measurements.fields.height_cm, required: !config.measurements.fields.height_cm.required } } } })}
                />
                <FieldToggle
                  label="Bust"
                  field={config.measurements.fields.bust_cm}
                  onToggle={() => onChange({ ...config, measurements: { ...config.measurements, fields: { ...config.measurements.fields, bust_cm: { ...config.measurements.fields.bust_cm, enabled: !config.measurements.fields.bust_cm.enabled } } } })}
                  onRequiredToggle={() => onChange({ ...config, measurements: { ...config.measurements, fields: { ...config.measurements.fields, bust_cm: { ...config.measurements.fields.bust_cm, required: !config.measurements.fields.bust_cm.required } } } })}
                />
                <FieldToggle
                  label="Waist"
                  field={config.measurements.fields.waist_cm}
                  onToggle={() => onChange({ ...config, measurements: { ...config.measurements, fields: { ...config.measurements.fields, waist_cm: { ...config.measurements.fields.waist_cm, enabled: !config.measurements.fields.waist_cm.enabled } } } })}
                  onRequiredToggle={() => onChange({ ...config, measurements: { ...config.measurements, fields: { ...config.measurements.fields, waist_cm: { ...config.measurements.fields.waist_cm, required: !config.measurements.fields.waist_cm.required } } } })}
                />
                <FieldToggle
                  label="Hips"
                  field={config.measurements.fields.hips_cm}
                  onToggle={() => onChange({ ...config, measurements: { ...config.measurements, fields: { ...config.measurements.fields, hips_cm: { ...config.measurements.fields.hips_cm, enabled: !config.measurements.fields.hips_cm.enabled } } } })}
                  onRequiredToggle={() => onChange({ ...config, measurements: { ...config.measurements, fields: { ...config.measurements.fields, hips_cm: { ...config.measurements.fields.hips_cm, required: !config.measurements.fields.hips_cm.required } } } })}
                />
                <FieldToggle
                  label="Shoe size"
                  field={config.measurements.fields.shoe_size}
                  onToggle={() => onChange({ ...config, measurements: { ...config.measurements, fields: { ...config.measurements.fields, shoe_size: { ...config.measurements.fields.shoe_size, enabled: !config.measurements.fields.shoe_size.enabled } } } })}
                  onRequiredToggle={() => onChange({ ...config, measurements: { ...config.measurements, fields: { ...config.measurements.fields, shoe_size: { ...config.measurements.fields.shoe_size, required: !config.measurements.fields.shoe_size.required } } } })}
                />
                <FieldToggle
                  label="Hair colour"
                  field={config.measurements.fields.hair_color}
                  onToggle={() => onChange({ ...config, measurements: { ...config.measurements, fields: { ...config.measurements.fields, hair_color: { ...config.measurements.fields.hair_color, enabled: !config.measurements.fields.hair_color.enabled } } } })}
                  onRequiredToggle={() => onChange({ ...config, measurements: { ...config.measurements, fields: { ...config.measurements.fields, hair_color: { ...config.measurements.fields.hair_color, required: !config.measurements.fields.hair_color.required } } } })}
                />
                <FieldToggle
                  label="Eye colour"
                  field={config.measurements.fields.eye_color}
                  onToggle={() => onChange({ ...config, measurements: { ...config.measurements, fields: { ...config.measurements.fields, eye_color: { ...config.measurements.fields.eye_color, enabled: !config.measurements.fields.eye_color.enabled } } } })}
                  onRequiredToggle={() => onChange({ ...config, measurements: { ...config.measurements, fields: { ...config.measurements.fields, eye_color: { ...config.measurements.fields.eye_color, required: !config.measurements.fields.eye_color.required } } } })}
                />
              </div>
            )}
          </div>

          {/* Digis */}
          <div className="p-3 rounded-lg border border-nice-border">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Toggle
                  on={config.digis.enabled}
                  onToggle={() => onChange({ ...config, digis: { ...config.digis, enabled: !config.digis.enabled } })}
                />
                <span className="text-sm font-medium">Digitals</span>
              </div>
              {config.digis.enabled && (
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={config.digis.required}
                    onChange={(e) => onChange({ ...config, digis: { ...config.digis, required: e.target.checked } })}
                    className="rounded"
                  />
                  <span className="text-xs text-gray-500">Required</span>
                </label>
              )}
            </div>
            {config.digis.enabled && (
              <div className="flex gap-3 mt-2 pl-11">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-gray-400">Min</span>
                  <input
                    type="number"
                    min="1"
                    max="10"
                    value={config.digis.min}
                    onChange={(e) => onChange({ ...config, digis: { ...config.digis, min: parseInt(e.target.value) || 1 } })}
                    className="w-14 px-2 py-1 rounded border border-nice-border text-xs text-center focus:outline-none"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-gray-400">Max</span>
                  <input
                    type="number"
                    min="1"
                    max="20"
                    value={config.digis.max}
                    onChange={(e) => onChange({ ...config, digis: { ...config.digis, max: parseInt(e.target.value) || 8 } })}
                    className="w-14 px-2 py-1 rounded border border-nice-border text-xs text-center focus:outline-none"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Portfolio */}
          <div className="p-3 rounded-lg border border-nice-border">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Toggle
                  on={config.portfolio.enabled}
                  onToggle={() => onChange({ ...config, portfolio: { ...config.portfolio, enabled: !config.portfolio.enabled } })}
                />
                <span className="text-sm font-medium">Portfolio</span>
              </div>
              {config.portfolio.enabled && (
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={config.portfolio.required}
                    onChange={(e) => onChange({ ...config, portfolio: { ...config.portfolio, required: e.target.checked } })}
                    className="rounded"
                  />
                  <span className="text-xs text-gray-500">Required</span>
                </label>
              )}
            </div>
            {config.portfolio.enabled && (
              <div className="flex gap-3 mt-2 pl-11">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-gray-400">Max</span>
                  <input
                    type="number"
                    min="1"
                    max="20"
                    value={config.portfolio.max}
                    onChange={(e) => onChange({ ...config, portfolio: { ...config.portfolio, max: parseInt(e.target.value) || 10 } })}
                    className="w-14 px-2 py-1 rounded border border-nice-border text-xs text-center focus:outline-none"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Self Tape */}
          <div className="p-3 rounded-lg border border-nice-border">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Toggle
                  on={config.self_tape.enabled}
                  onToggle={() => onChange({ ...config, self_tape: { ...config.self_tape, enabled: !config.self_tape.enabled } })}
                />
                <span className="text-sm font-medium">Self tape</span>
              </div>
              {config.self_tape.enabled && (
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={config.self_tape.required}
                    onChange={(e) => onChange({ ...config, self_tape: { ...config.self_tape, required: e.target.checked } })}
                    className="rounded"
                  />
                  <span className="text-xs text-gray-500">Required</span>
                </label>
              )}
            </div>
            {config.self_tape.enabled && (
              <p className="text-xs text-gray-400 mt-2 pl-11">
                Applicants will paste a link (YouTube, Vimeo, Google Drive, etc.)
              </p>
            )}
          </div>

          {/* Previous Work */}
          <div className="p-3 rounded-lg border border-nice-border">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Toggle
                  on={config.previous_work.enabled}
                  onToggle={() => onChange({ ...config, previous_work: { ...config.previous_work, enabled: !config.previous_work.enabled } })}
                />
                <span className="text-sm font-medium">Previous work</span>
              </div>
              {config.previous_work.enabled && (
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={config.previous_work.required}
                    onChange={(e) => onChange({ ...config, previous_work: { ...config.previous_work, required: e.target.checked } })}
                    className="rounded"
                  />
                  <span className="text-xs text-gray-500">Required</span>
                </label>
              )}
            </div>
            {config.previous_work.enabled && (
              <p className="text-xs text-gray-400 mt-2 pl-11">
                Applicants paste links to examples of past work (one per line).
              </p>
            )}
          </div>

          {/* Experience */}
          <div className="p-3 rounded-lg border border-nice-border">
            <div className="flex items-center gap-2">
              <Toggle
                on={config.experience.enabled}
                onToggle={() => onChange({ ...config, experience: { enabled: !config.experience.enabled } })}
              />
              <span className="text-sm font-medium">Experience</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
