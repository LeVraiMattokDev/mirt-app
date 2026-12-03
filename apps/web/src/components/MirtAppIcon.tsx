// The production icon, as GitHub shows the Mirt app, whatever this build's channel.
import appIconUrl from "../../../../assets/prod/mirt-web-apple-touch-180.png";

export function MirtAppIcon(props: { readonly className?: string }) {
  return <img src={appIconUrl} alt="" className={props.className} />;
}
