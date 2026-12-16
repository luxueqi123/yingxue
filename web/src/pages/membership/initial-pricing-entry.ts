import styles from "./pricing.css?inline";
import initialStyles from "./initial-pricing.css?inline";
import { showInitialPricing } from "./initial-pricing";

showInitialPricing(styles + "\n" + initialStyles);
