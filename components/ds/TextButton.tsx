import React from "react";
import styles from "./TextButton.module.css";
import pixel from "./pixel.module.css";
import { cx } from "./cx";

export interface TextButtonProps
    extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "className"> {
    /** Escape hatch for layout only — spacing and visibility, never colour. */
    className?: string;
}

/** A button that reads as a link, for a minor action inside a line of text. Inherits the line's size and ink. */
export default function TextButton({ className, type = "button", ...rest }: TextButtonProps) {
    return <button type={type} className={cx(styles.text, pixel.pointer, className)} {...rest} />;
}
