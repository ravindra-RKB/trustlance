"use client";

import type { JobDetail } from "@trustlance/indexer/types";
import { useState } from "react";
import { ratePlan } from "@/lib/actions";
import { useCompletedJob } from "@/lib/hooks";
import { useAppConfig } from "./config-provider";
import type { Role } from "./job-view";
import { TextForm } from "./text-form";
import { useTx } from "./tx";
import { Panel, Person, Stars } from "./ui";

export function RatingPanel({ job, role }: { job: JobDetail; role: Role }) {
  const config = useAppConfig();
  const review = useTx();
  const record = useCompletedJob(job.id);
  const [stars, setStars] = useState(0);
  const [missing, setMissing] = useState(false);
  const canRate =
    record &&
    ((role === "client" && !record.clientRated) || (role === "freelancer" && !record.freelancerRated));
  if (job.ratings.length === 0 && !canRate) return null;

  return (
    <Panel title="Ratings">
      {job.ratings.length > 0 && (
        <ul className="space-y-4">
          {job.ratings.map((rating) => (
            <li key={rating.rater}>
              <Stars value={rating.stars} />
              {rating.comment && <p className="break-words">{rating.comment}</p>}
              <p className="text-sm text-muted">
                from <Person address={rating.rater} />
              </p>
            </li>
          ))}
        </ul>
      )}
      {canRate && (
        <div className={job.ratings.length > 0 ? "mt-5 border-t pt-5" : ""}>
          <fieldset>
            <legend className="font-semibold">
              How was working with the {role === "client" ? "freelancer" : "client"}?
            </legend>
            <div className="mt-2 flex gap-1">
              {[1, 2, 3, 4, 5].map((value) => (
                <label
                  key={value}
                  className={`grid size-11 cursor-pointer place-items-center rounded-md border font-semibold tabular-nums has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-link ${
                    stars === value ? "border-ink bg-accent text-accent-ink" : "hover:bg-sunken"
                  }`}
                >
                  <input
                    type="radio"
                    name="stars"
                    className="sr-only"
                    checked={stars === value}
                    onChange={() => {
                      setStars(value);
                      setMissing(false);
                    }}
                  />
                  {value}
                  <span className="sr-only"> out of 5 stars</span>
                </label>
              ))}
            </div>
            {missing && (
              <p role="alert" className="mt-1.5 text-sm font-semibold text-disputed">
                Choose 1 to 5 stars first.
              </p>
            )}
          </fieldset>
          <div className="mt-4">
            <TextForm
              label="Comment (optional)"
              minLength={0}
              maxBytes={500}
              submitLabel="Rate"
              onSubmit={(comment) => {
                if (stars === 0) setMissing(true);
                else review(ratePlan(config, job.id, stars, comment));
              }}
            />
          </div>
        </div>
      )}
    </Panel>
  );
}
