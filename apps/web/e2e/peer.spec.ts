import { expect, test } from "@playwright/test";

test("the public site introduces genuine peer exchange at desktop and mobile widths", async ({page}, info) => {
  for (const width of [1440,390]) {
    await page.setViewportSize({width,height:900});
    await page.goto("/");
    await expect(page.getByRole("heading",{name:"AI can give you an answer. But can it teach you to work with people?"})).toBeVisible();
    await expect(page.getByRole("heading",{name:"Exchange expertise"})).toBeVisible();
    await expect(page.getByRole("link",{name:"Start your SHIFT"})).toHaveAttribute("href","/account?mode=register");
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.screenshot({path:info.outputPath("peer-home-"+width+".png"),fullPage:true});
  }
});

test("the peer data endpoints require real authentication",async({request,baseURL})=>{
  expect((await request.get("/api/workflow/peer/overview")).status()).toBe(401);
  const response=await request.post("/api/workflow/peer/exchange",{
    headers:{origin:new URL(baseURL || "http://localhost:3000").origin},
    data:{exchange_id:"00000000-0000-4000-8000-000000000001"},
  });
  expect(response.status()).toBe(401);
});

test("invitation token stays out of request URLs and survives opening the sign-in screen",async({page})=>{
  const example="a".repeat(43);
  await page.goto("/connect#"+example);
  await expect(page.getByRole("heading",{name:"Exchange expertise"})).toBeVisible();
  await expect.poll(()=>page.evaluate(()=>sessionStorage.getItem("shift-peer-invite"))).toBe(example);
  expect(new URL(page.url()).hash).toBe("");
  await page.getByRole("link",{name:"Sign in or register"}).click();
  await expect(page).toHaveURL(/\/account$/);
});

test("a portfolio fragment opened in the same tab triggers the private viewer request", async ({ page }) => {
  await page.goto("/portfolio");
  await page.getByText("Open the full link shared by the student.").waitFor();
  const request=page.waitForRequest(item=>item.url().endsWith("/api/portfolio"));
  await page.goto("/portfolio#"+"x".repeat(43));
  const opened=await request;
  expect(opened.method()).toBe("POST");
  expect(opened.postDataJSON()).toEqual({token:"x".repeat(43)});
});
