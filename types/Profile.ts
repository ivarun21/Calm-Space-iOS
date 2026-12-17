export type Profile = {
  id: string;
  name: string;
  username: string;
  type: string;
  registration_number: number;
  course?:string;
  phone_number: number;
  date_of_birth: string;
  email: string;
  profile_picture_index?: number;
  bio?: string | null;
};