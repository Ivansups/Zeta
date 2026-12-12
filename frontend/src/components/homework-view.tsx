"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";

import { HomeworkDescription } from "@/components/homework-description";
import { Modal } from "@/components/ui/modal";

export type HomeworkViewData = {
  title: string;
  description: string;
  meta: string[];
};

/**
 * Full-text homework view. Cards truncate long descriptions, so this modal is
 * the only place where the task can be read and copied in full.
 */
export function HomeworkView({
  data,
  onClose,
}: {
  data: HomeworkViewData;
  onClose: () => void;
}): React.JSX.Element {
  const [copied, setCopied] = useState(false);

  async function copyDescription(): Promise<void> {
    try {
      await navigator.clipboard.writeText(data.description);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      eyebrow="Домашнее задание"
      title={data.title}
      maxWidth="620px"
      footer={
        <div className="modal-actions-row">
          <button className="button button-secondary" type="button" onClick={onClose}>
            Закрыть
          </button>
          <button
            className="button button-primary"
            type="button"
            onClick={() => void copyDescription()}
          >
            {copied ? <Check size={16} /> : <Copy size={16} />}
            {copied ? "Скопировано" : "Скопировать текст"}
          </button>
        </div>
      }
    >
      {data.meta.length > 0 ? (
        <div className="homework-view-chips">
          {data.meta.map((item, index) => (
            <span
              key={`${index}-${item}`}
              className={`homework-view-chip${index === 0 ? " is-accent" : ""}`}
            >
              {item}
            </span>
          ))}
        </div>
      ) : null}
      <div className="homework-view-text">
        <HomeworkDescription text={data.description} />
      </div>
    </Modal>
  );
}
