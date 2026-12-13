let _ = .<42 * 1>.
let _ = .<42 * .~(match 1 with | _ -> .<1>.)>.

let csp = 1
(* CSP - note highlighting for lifting vs receiving *)
let _ = .<42 * csp>.
(* passthrough-CSP - note highlighting when lifting AND receiving *)
let _ = .<42 * Runcode.run .<42 * csp>.>.

(* obligatory *)
let rec spower p n =
  if p = 0 then .<1>.
  else .<.~n * .~(spower (p - 1) n)>.

(* Examples from MetaOCaml: 10 years later *)
let eta = fun f -> .<fun x -> .~(f .<x>.)>.

let factors_of_two n =
  let rec aux k m =
    if m land 1 = 1 then (k, m)
    else aux (k + 1) (m lsr 1)
  in aux 0 n

let rec mul (n:int) (x:int code) : int code = match n with
| 0 -> .<0>.
| 1 -> x
| n when n < 0 -> .< - .~(mul (-n) x) >.
| n when n land 1 = 1 -> .< .~x + .~(mul (n-1) x) >.
| n -> let (k,m) = factors_of_two n in .< Int.shift_left .~(mul m x) k >.

let c     = .< let x = read_int () in let y = read_int () in 5 * (x + 1) + y >.
let copt  = .< let x = read_int () in let y = read_int () in .~(mul 5 .<(x + 1)>.) + y >.
let copt2 = .< let x = read_int () in let y = read_int () in .~(letl .<(x + 1)>. (mul 5)) + y >.
let copt3 = .< let x = read_int () in let y = read_int () in .~(mul 5 (genlet .<(x + 1)>.)) + y >.



