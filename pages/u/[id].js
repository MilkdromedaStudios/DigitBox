import Head from "next/head";
import { supabase } from "../../lib/supabaseClient";

export const config = { runtime: "experimental-edge" };

export default function PublicProfile({ profile }) {
  if (!profile) {
    return (
      <div className="content">
        <Head>
          <title>Profile not found | DigitBox</title>
          <meta name="robots" content="noindex" />
        </Head>
        <h1>Profile not found</h1>
      </div>
    );
  }
  const name = profile.display_name || "User";
  return (
    <div className="content">
      <Head>
        <title>{name + " | DigitBox"}</title>
        {/* Member profiles are a name and an avatar: nothing for search. */}
        <meta name="robots" content="noindex,follow" />
      </Head>
      <section className="section" style={{ maxWidth: 640 }}>
        <div className="profile-box">
          <img src={profile.avatar_data_url || "https://ui-avatars.com/api/?name=User&background=333&color=fff"} className="profile-avatar" alt="avatar" />
          <div>
            <h2 style={{ margin: 0 }}>{name}</h2>
            <p className="post-meta">{profile.identity_label || "Member"}</p>
          </div>
        </div>
      </section>
    </div>
  );
}

export async function getServerSideProps({ params }) {
  if (!supabase) return { props: { profile: null } };
  const { data } = await supabase.from("profiles").select("display_name,identity_label,avatar_data_url").eq("id", params.id).maybeSingle();
  return { props: { profile: data || null } };
}
